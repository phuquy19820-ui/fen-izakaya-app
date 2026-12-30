// Phân tích menu: doanh số từng món kèm "nhóm menu" (Yakitori, Lẩu, Sashimi…).
// Nhóm lấy theo: người dùng tự xếp > nhóm thực đơn CUKCUK (nếu đủ chi tiết) > đoán theo tên món.
const { newGroupOf, menuItemOf, GROUP_NAMES } = require('./newMenu');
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
    const to = isDate(req.query.to) ? req.query.to : '2999-12-31';
    try {
      // Kỳ phân tích: 7 tháng kết thúc ở "Đến ngày"; tốc độ bán = trung bình 3 tháng gần nhất.
      // Tháng cuối mới có ít ngày (trước ngày 25) thì chỉ tính đến hết tháng trước để khỏi kéo tụt trung bình.
      const last = (await pool.query(`SELECT to_char(MAX(sale_date), 'YYYY-MM-DD') AS b FROM cukcuk_daily_sales WHERE branch_id = $1 AND sale_date <= $2`, [branchId, to])).rows[0].b;
      if (!last) return res.json({ success: true, data: { months: [], recent: [], dishes: [], newGroups: GROUP_NAMES } });
      const ym = (y, m) => new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
      const [y, mo, day] = last.split('-').map(Number);
      const endOffset = day < 25 ? 1 : 0;
      const wanted = Array.from({ length: 7 }, (_, i) => ym(y, mo - 1 - endOffset - (6 - i)));
      const monthly = (await pool.query(`SELECT dish_id, to_char(sale_date, 'YYYY-MM') AS ym, SUM(quantity_sold) AS qty, SUM(revenue) AS revenue FROM cukcuk_daily_sales
        WHERE branch_id = $1 AND to_char(sale_date, 'YYYY-MM') = ANY($2) AND sale_date <= $3 GROUP BY 1, 2`, [branchId, wanted, to])).rows;
      const have = new Set(monthly.map((r) => r.ym));
      const months = wanted.filter((m) => have.has(m));
      const recent = months.slice(-3);
      const byDish = new Map();
      monthly.forEach((r) => {
        const d = byDish.get(r.dish_id) || { m: {}, total: 0, rq: 0, rr: 0 };
        d.m[r.ym] = Number(r.qty) || 0; d.total += Number(r.qty) || 0;
        if (recent.includes(r.ym)) { d.rq += Number(r.qty) || 0; d.rr += Number(r.revenue) || 0; }
        byDish.set(r.dish_id, d);
      });
      const rows = (await pool.query(`SELECT s.dish_id AS code, COALESCE(MAX(m.cukcuk_name), MAX(s.dish_name)) AS name, COALESCE(MAX(m.cukcuk_kind), '') AS kind
        FROM cukcuk_daily_sales s LEFT JOIN dish_code_map m ON m.branch_id = s.branch_id AND m.cukcuk_code = s.dish_id
        WHERE s.branch_id = $1 AND s.dish_id = ANY($2) GROUP BY s.dish_id`, [branchId, Array.from(byDish.keys())])).rows;
      const custom = new Map((await pool.query('SELECT dish_code, group_name FROM dish_menu_group WHERE branch_id = $1', [branchId])).rows.map((r) => [r.dish_code, r.group_name]));
      const fresh = new Map((await pool.query('SELECT dish_code, group_name FROM dish_new_group WHERE branch_id = $1', [branchId])).rows.map((r) => [r.dish_code, r.group_name]));
      const cat = new Map();
      (await pool.query(`SELECT DISTINCT ON (item_code) item_code, category FROM cukcuk_invoice_items WHERE branch_id = $1 AND COALESCE(TRIM(category), '') <> ''`, [branchId])
        .catch(() => ({ rows: [] }))).rows.forEach((r) => cat.set(r.item_code, r.category.trim()));
      (await pool.query(`SELECT item_code, category_name FROM cukcuk_menu WHERE branch_id = $1 AND COALESCE(TRIM(category_name), '') <> ''`, [branchId]))
        .rows.forEach((r) => cat.set(r.item_code, r.category_name.trim()));
      // chỉ món còn bán trong 3 tháng gần nhất (coi là còn trên menu)
      res.json({ success: true, data: { newGroups: GROUP_NAMES, months, recent, dishes: rows.filter((r) => byDish.get(r.code).rq > 0).map((r) => {
        const c = cat.get(r.code) || ''; const d = byDish.get(r.code);
        return { code: r.code, name: r.name, kind: r.kind || 'Khác', m: d.m, total: d.total, price: d.rr / d.rq, rq: d.rq, rr: d.rr, menuName: (menuItemOf(r.name) || {}).name || '',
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
