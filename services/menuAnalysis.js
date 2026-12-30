// Phân tích menu: doanh số từng món kèm "nhóm menu" (Yakitori, Lẩu, Sashimi…).
// Nhóm lấy theo: người dùng tự xếp > nhóm thực đơn CUKCUK (nếu đủ chi tiết) > đoán theo tên món.
const { newGroupOf, GROUP_NAMES } = require('./newMenu');
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const nz = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
const COARSE = /^(|nhom mon an|mon an|mon an choi|mon an chinh|nhom do uong|do uong|nhom khac|khac|nhom set|set 1)$/;
const GUESS = [
  [/combo|^set /, 'Combo & Set'], [/\blau\b/, 'Lẩu'], [/sashimi/, 'Sashimi'], [/sushi|maki|\broll\b|com cuon/, 'Roll & Sushi'],
  [/yakitori|\bxien\b/, 'Yakitori'], [/salad|rau tron/, 'Salad'], [/\bgoi\b|\bkho\b/, 'Gỏi & Khô'], [/\bsoup\b|\bsup\b|\bcanh\b|\bchao\b/, 'Soup & Cháo'],
  [/\bcom\b|\bmi\b|mien|\bbun\b|\bpho\b|udon|ramen|soba|\bxoi\b/, 'Cơm, Mì & Xôi'], [/nuong/, 'Món nướng'], [/chien|karaage|tempura/, 'Món chiên'],
  [/xao|\blac\b|\bchay toi\b/, 'Món xào'], [/hap|luoc/, 'Món hấp, luộc'], [/trai cay|\bkem\b|\bche\b|banh flan|trang mieng/, 'Tráng miệng'], [/khan lanh|khan giay/, 'Không tính'],
  [/\btom\b|\bmuc\b|\bca\b|\bhau\b|\boc\b|\bngheu\b|\bcua\b|\bso\b|bach tuoc|hai san|\bghe\b/, 'Hải sản'], [/\bbo\b|\bheo\b|\bga\b|\bvit\b|suon|gio heo|\bde\b|\bech\b/, 'Món thịt'], [/\brau\b|\bnam\b|dau hu|dau phu|\bcai\b|khoai|bap\b/, 'Rau, nấm & đậu']
];
const guess = (name) => { const t = nz(name); const g = GUESS.find(([re]) => re.test(t)); return g ? g[1] : 'Món khác'; };

function register(app, pool) {
  pool.query(`CREATE TABLE IF NOT EXISTS dish_menu_group (branch_id VARCHAR(50) NOT NULL, dish_code VARCHAR(100) NOT NULL, group_name VARCHAR(80) NOT NULL, PRIMARY KEY (branch_id, dish_code))`)
    .catch((e) => console.error('Menu analysis init error:', e.message));
  pool.query(`CREATE TABLE IF NOT EXISTS dish_new_group (branch_id VARCHAR(50) NOT NULL, dish_code VARCHAR(100) NOT NULL, group_name VARCHAR(80) NOT NULL, PRIMARY KEY (branch_id, dish_code))`)
    .catch((e) => console.error('Menu analysis init error:', e.message));

  app.get('/api/sales/menu-analysis/:branchId', async (req, res) => {
    const { branchId } = req.params;
    const from = isDate(req.query.from) ? req.query.from : '1970-01-01';
    const to = isDate(req.query.to) ? req.query.to : '2999-12-31';
    try {
      const rows = (await pool.query(`SELECT s.dish_id AS code, COALESCE(MAX(m.cukcuk_name), MAX(s.dish_name)) AS name, COALESCE(MAX(m.cukcuk_kind), '') AS kind,
          SUM(s.quantity_sold) AS qty, SUM(s.revenue) AS revenue
        FROM cukcuk_daily_sales s LEFT JOIN dish_code_map m ON m.branch_id = s.branch_id AND m.cukcuk_code = s.dish_id
        WHERE s.branch_id = $1 AND s.sale_date BETWEEN $2 AND $3 GROUP BY s.dish_id`, [branchId, from, to])).rows;
      const range = (await pool.query(`SELECT to_char(MIN(sale_date), 'YYYY-MM-DD') AS a, to_char(MAX(sale_date), 'YYYY-MM-DD') AS b FROM cukcuk_daily_sales
        WHERE branch_id = $1 AND sale_date BETWEEN $2 AND $3`, [branchId, from, to])).rows[0];
      const custom = new Map((await pool.query('SELECT dish_code, group_name FROM dish_menu_group WHERE branch_id = $1', [branchId])).rows.map((r) => [r.dish_code, r.group_name]));
      const fresh = new Map((await pool.query('SELECT dish_code, group_name FROM dish_new_group WHERE branch_id = $1', [branchId])).rows.map((r) => [r.dish_code, r.group_name]));
      const cat = new Map();
      (await pool.query(`SELECT DISTINCT ON (item_code) item_code, category FROM cukcuk_invoice_items WHERE branch_id = $1 AND COALESCE(TRIM(category), '') <> ''`, [branchId])
        .catch(() => ({ rows: [] }))).rows.forEach((r) => cat.set(r.item_code, r.category.trim()));
      (await pool.query(`SELECT item_code, category_name FROM cukcuk_menu WHERE branch_id = $1 AND COALESCE(TRIM(category_name), '') <> ''`, [branchId]))
        .rows.forEach((r) => cat.set(r.item_code, r.category_name.trim()));
      const days = range.a ? Math.round((Date.parse(range.b) - Date.parse(range.a)) / 86400000) + 1 : 0;
      res.json({ success: true, data: { newGroups: GROUP_NAMES, days, from: range.a, to: range.b, dishes: rows.map((r) => {
        const c = cat.get(r.code) || '';
        return { code: r.code, name: r.name, kind: r.kind || 'Khác', qty: Number(r.qty) || 0, revenue: Number(r.revenue) || 0,
          group: custom.get(r.code) || (!COARSE.test(nz(c)) ? c : guess(r.name)), custom: custom.has(r.code), newGroup: fresh.get(r.code) || newGroupOf(r.name), newCustom: fresh.has(r.code) };
      }) } });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  // Xếp nhóm menu cho một món; để trống = trở về nhóm tự động
  app.post('/api/sales/menu-group/:branchId', async (req, res) => {
    const code = String((req.body || {}).code || '').substring(0, 100);
    const group = String((req.body || {}).group || '').trim().substring(0, 80);
    const table = (req.body || {}).type === 'new' ? 'dish_new_group' : 'dish_menu_group';
    if (!code) return res.status(400).json({ success: false, message: 'Thiếu mã món' });
    try {
      if (group) await pool.query(`INSERT INTO ${table} (branch_id, dish_code, group_name) VALUES ($1,$2,$3) ON CONFLICT (branch_id, dish_code) DO UPDATE SET group_name = EXCLUDED.group_name`, [req.params.branchId, code, group]);
      else await pool.query(`DELETE FROM ${table} WHERE branch_id = $1 AND dish_code = $2`, [req.params.branchId, code]);
      res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });
}

module.exports = { register };
