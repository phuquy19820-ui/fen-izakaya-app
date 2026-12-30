// Phiếu đặt hàng hằng ngày của Bếp và Vận hành. Phiếu liệt kê sẵn TẤT CẢ NVL / hàng hóa của chi nhánh theo nhóm hàng CUKCUK;
// nhân viên chỉ nhập Số lượng tồn / Số lượng đặt. Khi lưu, chỉ các mã có số lượng đặt được ghi lại và tự đưa vào:
//   - Sổ theo dõi đơn đặt hàng + Nhập thực tế so với đơn đặt hàng (bảng purchase_orders của Sổ mua hàng),
//   - Theo dõi giao hàng Bếp (bảng kitchen_orders: đặt - dự kiến dùng - thực mua),
//   - cột "Bếp/VH đặt" trong Kế hoạch mua.

const branchCode = require('./branchCode');
const { cukcukGroupMap, warmGroupContext, materialGroupOf, itemGroupOf, NO_GROUP } = require('./itemGroup');

const DEPTS = { kitchen: { title: 'Đơn đặt hàng Bếp', short: 'BEP', idx: 0, groups: ['food'] }, ops: { title: 'Đơn đặt hàng Vận hành', short: 'VH', idx: 1, groups: ['drink', 'ccdc'] } };
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const n0 = (v) => { const x = Number(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(x) ? x : 0; };
const s = (v, max) => String(v == null ? '' : v).trim().substring(0, max);
const CYCLES = { day: 'Hàng ngày', week: 'Hàng tuần', month: 'Hàng tháng' };
const nz = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
// Chu kỳ đặt hàng mặc định theo nhóm / tên hàng (thu mua có thể đổi từng mã hoặc cả nhóm): tươi = ngày, đông lạnh = tuần, hàng khô / gia vị / CCDC = tháng
function defaultCycle(group, name, dept) {
  const t = nz(group) + ' ' + nz(name);
  if (/dong lanh|frozen/.test(t)) return 'week';
  if (/\btuoi\b|rau|cu qua|trai cay|hai san|thit|\bca\b|tom|muc|trung|sua tuoi|banh mi/.test(t)) return 'day';
  if (/\bkho\b|gia vi|do hop|dau an|\bbot\b|\bgao\b|bao bi|ccdc|vat tu|dung cu|tieu hao|nuoc ngot|\bbia\b|ruou|sake|whisky|vang/.test(t)) return 'month';
  return dept === 'kitchen' ? 'day' : 'week';
}
const vn = (d) => String(d).split('-').reverse().join('/');
const fmtSpec = (r) => { const k = Number(r.conversion_rate) || 0; return k > 1 && r.unit_recipe && r.unit_purchase && r.unit_recipe !== r.unit_purchase ? `${k.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ${r.unit_recipe}/${r.unit_purchase}` : ''; };

async function init(pool) {
  await pool.query('DROP TABLE IF EXISTS dept_order_lines'); // bản cũ (theo mẫu phiếu thiết lập tay) — thay bằng bản theo mã NVL
  await pool.query('DROP TABLE IF EXISTS dept_order_items');
  await pool.query(`CREATE TABLE IF NOT EXISTS dept_orders (
    id SERIAL PRIMARY KEY, branch_id VARCHAR(50) NOT NULL, dept VARCHAR(20) NOT NULL, order_date DATE NOT NULL, status VARCHAR(12) NOT NULL DEFAULT 'saved',
    note VARCHAR(500) DEFAULT '', created_by VARCHAR(80), staff_name VARCHAR(120), submitted_at TIMESTAMP, approved_by VARCHAR(120), approved_at TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE (branch_id, dept, order_date)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS dept_item_cycle (
    branch_id VARCHAR(50) NOT NULL, item_code VARCHAR(100) NOT NULL, cycle VARCHAR(10) NOT NULL, PRIMARY KEY (branch_id, item_code)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS dept_order_qty (
    order_id INT NOT NULL REFERENCES dept_orders(id) ON DELETE CASCADE, material_id VARCHAR(50) NOT NULL, group_name VARCHAR(120),
    name VARCHAR(255), spec VARCHAR(160), unit VARCHAR(40), stock_qty NUMERIC(18,4), order_qty NUMERIC(18,4), PRIMARY KEY (order_id, material_id)
  )`);
  // Mỗi lần đặt là một phiếu riêng có số phiếu (trước đây mỗi ngày chỉ một phiếu cho mỗi bộ phận)
  for (const col of ['order_no VARCHAR(20)', 'order_seq INT', 'client_key VARCHAR(40)']) await pool.query(`ALTER TABLE dept_orders ADD COLUMN IF NOT EXISTS ${col}`);
  await pool.query('ALTER TABLE dept_orders DROP CONSTRAINT IF EXISTS dept_orders_branch_id_dept_order_date_key');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS dept_orders_client_key ON dept_orders (branch_id, dept, client_key) WHERE client_key IS NOT NULL');
  // Bộ đếm theo chi nhánh + bộ phận + tháng: số đã cấp không dùng lại, kể cả khi phiếu bị xóa
  await pool.query(`CREATE TABLE IF NOT EXISTS dept_order_counter (
    branch_id VARCHAR(50) NOT NULL, dept VARCHAR(20) NOT NULL, ym VARCHAR(7) NOT NULL, last_no INT NOT NULL, PRIMARY KEY (branch_id, dept, ym)
  )`);
  await pool.query('ALTER TABLE dept_order_qty ADD COLUMN IF NOT EXISTS note VARCHAR(300)');
  await pool.query('ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS processed JSONB');
  await numberOldOrders(pool);
  await addBranchCode(pool);
}

// Phiếu đã cấp số trước khi có mã chi nhánh: chèn mã vào (giữ nguyên số thứ tự), đổi cả trên các báo cáo
async function addBranchCode(pool) {
  for (const t of ['dept_orders', 'purchase_orders', 'kitchen_orders']) await pool.query(`ALTER TABLE ${t} ALTER COLUMN order_no TYPE VARCHAR(40)`);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rows = (await client.query("SELECT id, branch_id, order_no FROM dept_orders WHERE order_no ~ '^(BEP|VH)-[0-9]+/' ORDER BY id FOR UPDATE")).rows;
    for (const o of rows) {
      const next = o.order_no.replace('-', `-${branchCode(o.branch_id)}-`);
      await client.query('UPDATE dept_orders SET order_no = $2 WHERE id = $1', [o.id, next]);
      for (const t of ['purchase_orders', 'kitchen_orders']) await client.query(`UPDATE ${t} SET order_no = $3 WHERE branch_id = $1 AND order_no = $2`, [o.branch_id, o.order_no, next]);
    }
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

async function nextNumber(client, branchId, dept, date) {
  const ym = date.substring(0, 7);
  const n = (await client.query(`INSERT INTO dept_order_counter (branch_id, dept, ym, last_no) VALUES ($1,$2,$3,1)
    ON CONFLICT (branch_id, dept, ym) DO UPDATE SET last_no = dept_order_counter.last_no + 1 RETURNING last_no`, [branchId, dept, ym])).rows[0].last_no;
  return { seq: n, orderNo: `${DEPTS[dept].short}-${branchCode(branchId)}-${n}/${ym.substring(5)}-${ym.substring(0, 4)}` };
}
// Seq của dòng đơn nội bộ trong purchase_orders: tách dải riêng để không làm nhảy số đơn mua hàng thường
const mirrorSeq = (dept, n) => 100000 + n * 2 + DEPTS[dept].idx;

// Cấp số cho các phiếu lập trước khi có số phiếu, đổi luôn số trên các báo cáo
async function numberOldOrders(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rows = (await client.query(`SELECT id, branch_id, dept, to_char(order_date, 'YYYY-MM-DD') AS d FROM dept_orders WHERE order_no IS NULL ORDER BY order_date, id FOR UPDATE`)).rows;
    for (const o of rows) {
      if (!DEPTS[o.dept]) continue;
      const { seq, orderNo } = await nextNumber(client, o.branch_id, o.dept, o.d);
      const old = `DH-${DEPTS[o.dept].short}-${o.d.replace(/-/g, '')}`;
      await client.query('UPDATE dept_orders SET order_no = $2, order_seq = $3 WHERE id = $1', [o.id, orderNo, seq]);
      await client.query('UPDATE purchase_orders SET order_no = $3, seq = $4 WHERE branch_id = $1 AND order_no = $2', [o.branch_id, old, orderNo, mirrorSeq(o.dept, seq)]);
      await client.query('UPDATE kitchen_orders SET order_no = $3 WHERE branch_id = $1 AND order_no = $2', [o.branch_id, old, orderNo]);
    }
    await client.query('COMMIT');
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

// Chu kỳ của một dòng hàng trên đơn: theo thu mua đã đặt cho mã đó, chưa đặt thì theo gợi ý
async function cycleResolver(db, branchId) {
  const set = new Map((await db.query('SELECT item_code, cycle FROM dept_item_cycle WHERE branch_id = $1', [branchId])).rows.map((r) => [r.item_code, r.cycle]));
  return (line, dept) => set.get(line.code) || defaultCycle(line.group, line.name, dept || 'kitchen');
}

// Tổng số lượng Bếp / Vận hành đã đặt theo NVL trong một khoảng ngày — dùng cho Kế hoạch mua
async function deptQtyByMaterial(pool, branchId, from, to) {
  if (!isDate(from) || !isDate(to)) return new Map();
  const r = await pool.query(`SELECT COALESCE(sm.material_id, l.material_id) AS material_id, o.dept, SUM(l.order_qty) AS qty FROM dept_order_qty l JOIN dept_orders o ON o.id = l.order_id
    LEFT JOIN (SELECT DISTINCT ON (cukcuk_code) cukcuk_code, material_id FROM stock_code_map WHERE branch_id = $1 AND material_id IS NOT NULL ORDER BY cukcuk_code) sm ON sm.cukcuk_code = l.material_id
    WHERE o.branch_id = $1 AND o.order_date BETWEEN $2 AND $3 AND COALESCE(l.order_qty, 0) > 0 GROUP BY COALESCE(sm.material_id, l.material_id), o.dept`, [branchId, from, to]);
  const m = new Map();
  r.rows.forEach((x) => { const a = m.get(x.material_id) || { total: 0, kitchen: 0, ops: 0 }; const q = Number(x.qty) || 0; a.total += q; a[x.dept] = (a[x.dept] || 0) + q; m.set(x.material_id, a); });
  return m;
}

function register(app, pool) {
  init(pool).catch((e) => console.error('Dept orders init error:', e.message));
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { console.error('Dept orders error:', e); res.status(500).json({ success: false, message: e.message }); } };
  const okDept = (req, res) => { if (!DEPTS[req.params.dept]) { res.status(400).json({ success: false, message: 'Bộ phận không hợp lệ' }); return false; } return true; };

  // Danh sách hàng của phiếu: toàn bộ mặt hàng trong Tồn kho CUKCUK (mã = mã CUKCUK, khớp Sổ mua hàng) + NVL trong app chưa có trong tồn kho,
  // chia theo nhóm hàng CUKCUK; Bếp = Đồ ăn, Vận hành = Đồ uống + CCDC
  const catalog = async (branchId, dept) => {
    await warmGroupContext(pool, branchId);
    const groupOf = await cukcukGroupMap(pool, branchId);
    const out = []; const have = new Set();
    const stock = (await pool.query(`SELECT s.item_code, s.item_name, s.category_name, s.unit_name, c.large_unit, c.small_unit, c.ratio
      FROM (SELECT DISTINCT ON (item_code) item_code, item_name, category_name, unit_name FROM cukcuk_stock_daily WHERE branch_id = $1 ORDER BY item_code, stock_date DESC) s
      LEFT JOIN unit_conversions c ON c.branch_id = $1 AND c.item_code = s.item_code`, [branchId])).rows;
    stock.forEach((r) => {
      have.add(r.item_code);
      if (!DEPTS[dept].groups.includes(itemGroupOf(r.item_code, r.item_name, r.category_name))) return;
      const k = Number(r.ratio) || 0;
      out.push({ materialId: r.item_code, name: r.item_name, unit: r.large_unit || r.unit_name || '', spec: k > 1 && r.small_unit && r.large_unit ? `${k.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ${r.small_unit}/${r.large_unit}` : '', group: String(r.category_name || '').trim() || NO_GROUP });
    });
    const mapped = new Set((await pool.query('SELECT material_id FROM stock_code_map WHERE branch_id = $1 AND material_id IS NOT NULL', [branchId])).rows.map((r) => r.material_id));
    const rows = (await pool.query('SELECT material_id, material_name, unit_purchase, unit_recipe, conversion_rate, sub_group FROM raw_materials WHERE branch_id = $1', [branchId])).rows;
    rows.forEach((r) => {
      if (have.has(r.material_id) || mapped.has(r.material_id)) return;
      if (!DEPTS[dept].groups.includes(materialGroupOf(r.material_id, r.material_name, r.sub_group, branchId))) return;
      out.push({ materialId: r.material_id, name: r.material_name, unit: r.unit_purchase || '', spec: fmtSpec(r), group: groupOf(r.material_id) });
    });
    return out.filter((x) => !/ban thanh pham|\bbtp\b/.test(nz(x.group))); // bán thành phẩm tự sản xuất, không đặt mua
  };

  const findOrder = async (db, branchId, dept, id) => (Number(id) > 0
    ? (await db.query(`SELECT *, to_char(order_date, 'YYYY-MM-DD') AS d FROM dept_orders WHERE id = $1 AND branch_id = $2 AND dept = $3`, [Number(id), branchId, dept])).rows[0] || null
    : null);
  // Các phiếu đã lập trong ngày
  const dayOrders = async (branchId, dept, date) => (await pool.query(`SELECT o.id, o.order_no, COALESCE(NULLIF(o.staff_name, ''), o.created_by) AS staff, to_char(o.submitted_at + INTERVAL '7 hours', 'HH24:MI') AS t,
    (SELECT COUNT(*) FROM dept_order_qty l WHERE l.order_id = o.id AND COALESCE(l.order_qty, 0) > 0) AS items
    FROM dept_orders o WHERE o.branch_id = $1 AND o.dept = $2 AND o.order_date = $3 ORDER BY o.order_seq`, [branchId, dept, date])).rows
    .map((x) => ({ id: x.id, orderNo: x.order_no, staff: x.staff || '', time: x.t || '', items: Number(x.items) }));

  // id rỗng = phiếu mới (trống); có id = mở phiếu đã lưu để sửa
  const loadOrder = async (branchId, dept, date, id) => {
    const items = await catalog(branchId, dept);
    const o = await findOrder(pool, branchId, dept, id);
    const lines = o ? (await pool.query('SELECT * FROM dept_order_qty WHERE order_id = $1', [o.id])).rows : [];
    const byId = new Map(lines.map((l) => [l.material_id, l]));
    const cyc = new Map((await pool.query('SELECT item_code, cycle FROM dept_item_cycle WHERE branch_id = $1', [branchId])).rows.map((r) => [r.item_code, r.cycle]));
    const seen = new Set();
    const groups = new Map();
    const push = (it, l) => {
      const g = it.group || NO_GROUP;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({ materialId: it.materialId, code: String(it.materialId).replace(/^CK:/, ''), cycle: cyc.get(it.materialId) || defaultCycle(g, it.name, dept), cycleSet: cyc.has(it.materialId), name: it.name, spec: it.spec, unit: it.unit, stockQty: l && l.stock_qty !== null ? Number(l.stock_qty) : '', orderQty: l && l.order_qty !== null ? Number(l.order_qty) : '', note: (l && l.note) || '' });
    };
    items.forEach((it) => { seen.add(it.materialId); push(it, byId.get(it.materialId)); });
    // mã đã đặt nhưng không còn trong danh mục thì vẫn giữ trên phiếu
    lines.filter((l) => !seen.has(l.material_id)).forEach((l) => push({ materialId: l.material_id, name: l.name, spec: l.spec || '', unit: l.unit || '', group: l.group_name }, l));
    const list = Array.from(groups.entries()).sort((a, b) => (a[0] === NO_GROUP) - (b[0] === NO_GROUP) || a[0].localeCompare(b[0], 'vi'))
      .map(([name, its]) => ({ name, items: its.sort((a, b) => a.name.localeCompare(b.name, 'vi')) }));
    return { id: o ? o.id : null, orderNo: o ? o.order_no : '', dept, title: DEPTS[dept].title, date: o ? o.d : date, status: o ? o.status : 'new', note: o ? o.note : '', staffName: o ? o.staff_name || o.created_by : '', savedAt: o ? o.updated_at : null, others: await dayOrders(branchId, dept, date), groups: list };
  };

  // Chi tiết phiếu đã lưu: chỉ các mã có số lượng đặt
  const loadSaved = async (branchId, dept, date, id) => {
    const o = await findOrder(pool, branchId, dept, id);
    const lines = o ? (await pool.query('SELECT * FROM dept_order_qty WHERE order_id = $1 AND COALESCE(order_qty, 0) > 0', [o.id])).rows : [];
    const cyc = new Map((await pool.query('SELECT item_code, cycle FROM dept_item_cycle WHERE branch_id = $1', [branchId])).rows.map((r) => [r.item_code, r.cycle]));
    const groups = new Map();
    lines.forEach((l) => {
      const g = l.group_name || NO_GROUP;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({ materialId: l.material_id, code: String(l.material_id).replace(/^CK:/, ''), name: l.name, spec: l.spec || '', unit: l.unit || '', cycle: cyc.get(l.material_id) || defaultCycle(g, l.name, dept),
        stockQty: l.stock_qty !== null ? Number(l.stock_qty) : '', orderQty: Number(l.order_qty), note: l.note || '' });
    });
    const list = Array.from(groups.entries()).sort((a, b) => (a[0] === NO_GROUP) - (b[0] === NO_GROUP) || a[0].localeCompare(b[0], 'vi'))
      .map(([name, items]) => ({ name, items: items.sort((a, b) => a.name.localeCompare(b.name, 'vi')) }));
    return { id: o ? o.id : null, orderNo: o ? o.order_no : '', dept, title: DEPTS[dept].title, date: o ? o.d : date, status: o ? o.status : 'new', note: o ? o.note : '', staffName: o ? o.staff_name || o.created_by : '', savedAt: o ? o.updated_at : null, itemCount: lines.length, groups: list };
  };

  app.get('/api/dept-orders/summary/:branchId', wrap(async (req, res) => {
    const { branchId } = req.params;
    const from = isDate(req.query.from) ? req.query.from : new Date(Date.now() + 7 * 3600e3 - 6 * 86400e3).toISOString().slice(0, 10);
    const to = isDate(req.query.to) ? req.query.to : new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const orders = (await pool.query(`SELECT o.id, o.order_no, o.dept, to_char(o.order_date, 'YYYY-MM-DD') AS d, o.status, o.staff_name, o.created_by,
      (SELECT COUNT(*) FROM dept_order_qty l WHERE l.order_id = o.id AND COALESCE(l.order_qty, 0) > 0) AS items
      FROM dept_orders o WHERE o.branch_id = $1 AND o.order_date BETWEEN $2 AND $3 ORDER BY o.order_date DESC, o.dept, o.order_seq DESC`, [branchId, from, to])).rows;
    const lines = (await pool.query(`SELECT l.material_id, l.name, l.unit, l.group_name, o.dept, SUM(l.order_qty) AS qty FROM dept_order_qty l JOIN dept_orders o ON o.id = l.order_id
      WHERE o.branch_id = $1 AND o.order_date BETWEEN $2 AND $3 AND COALESCE(l.order_qty, 0) > 0
      GROUP BY l.material_id, l.name, l.unit, l.group_name, o.dept ORDER BY l.group_name, l.name`, [branchId, from, to])).rows;
    const cycleOf = await cycleResolver(pool, branchId);
    const marks = new Map((await pool.query('SELECT order_no, payload, processed FROM purchase_orders WHERE branch_id = $1 AND order_no = ANY($2) AND deleted_at IS NULL', [branchId, orders.map((o) => o.order_no)])).rows.map((r) => [r.order_no, r]));
    const handled = (o) => {
      const m = marks.get(o.order_no);
      if (!m) return 'none';
      const cycles = Array.from(new Set(((m.payload || {}).lines || []).map((l) => cycleOf(l, o.dept))));
      const n = cycles.filter((c) => (m.processed || {})[c]).length;
      return n === 0 ? 'none' : n === cycles.length ? 'all' : 'part';
    };
    res.json({ success: true, data: { from, to, orders: orders.map((o) => ({ handled: handled(o), id: o.id, orderNo: o.order_no || '', dept: o.dept, date: o.d, status: o.status, staff: o.staff_name || o.created_by || '', items: Number(o.items) })),
      items: lines.map((l) => ({ materialId: l.material_id || '', name: l.name, unit: l.unit || '', group: l.group_name || '', dept: l.dept, qty: Number(l.qty) })) } });
  }));

  // Chu kỳ đặt hàng (ngày / tuần / tháng) theo từng mã hàng — dùng chung cho phiếu Bếp và Vận hành
  app.put('/api/dept-orders/cycles/:branchId', wrap(async (req, res) => {
    const items = (Array.isArray(req.body.items) ? req.body.items : []).slice(0, 3000).filter((x) => x && x.materialId && CYCLES[x.cycle]);
    if (items.length === 0) return res.status(400).json({ success: false, message: 'Không có mã hàng hợp lệ' });
    await pool.query(`INSERT INTO dept_item_cycle (branch_id, item_code, cycle) SELECT $1, * FROM unnest($2::text[], $3::text[])
      ON CONFLICT (branch_id, item_code) DO UPDATE SET cycle = EXCLUDED.cycle`, [req.params.branchId, items.map((x) => s(x.materialId, 100)), items.map((x) => x.cycle)]);
    res.json({ success: true, message: `Đã đặt chu kỳ cho ${items.length} mặt hàng` });
  }));

  app.get('/api/dept-orders/:branchId/:dept/:date', wrap(async (req, res) => {
    if (!okDept(req, res)) return;
    if (!isDate(req.params.date)) return res.status(400).json({ success: false, message: 'Ngày không hợp lệ' });
    res.json({ success: true, data: req.query.only === '1' ? await loadSaved(req.params.branchId, req.params.dept, req.params.date, req.query.id) : await loadOrder(req.params.branchId, req.params.dept, req.params.date, req.query.id) });
  }));

  // Ghi phiếu vào Sổ theo dõi đơn đặt hàng (purchase_orders) và Theo dõi giao hàng Bếp (kitchen_orders). Không còn mã nào được đặt thì gỡ khỏi các báo cáo.
  const mirror = async (client, branchId, order, lines, who) => {
    const { dept, date, orderNo } = order;
    const d = DEPTS[dept];
    const [y, m] = date.split('-').map(Number);
    const seq = mirrorSeq(dept, order.seq);
    const payload = { buyerCompany: '', supplierCode: '', supplierName: `${d.title} (nội bộ)`, note: '', cycleLabel: `${d.title} ngày ${vn(date)}`, showPrice: false, source: 'dept-order',
      lines: lines.map((l) => ({ code: l.materialId, name: l.name, group: l.group, unit: l.unit, qty: l.orderQty, price: 0 })) };
    const exist = (await client.query('SELECT id, payload, processed FROM purchase_orders WHERE branch_id = $1 AND order_no = $2', [branchId, orderNo])).rows[0];
    // Sửa phiếu: chu kỳ nào đổi số lượng thì bỏ dấu "đã xử lý" để thu mua xem lại
    let processed = (exist && exist.processed) || null;
    if (processed) {
      const cycleOf = await cycleResolver(client, branchId);
      const sig = (ls, c) => ls.filter((l) => cycleOf(l, dept) === c).map((l) => `${l.code}:${Number(l.qty)}`).sort().join('|');
      const before = (exist.payload && exist.payload.lines) || [];
      processed = Object.fromEntries(Object.entries(processed).filter(([c]) => sig(before, c) === sig(payload.lines, c)));
    }
    if (lines.length === 0) {
      if (exist) await client.query('UPDATE purchase_orders SET deleted_at = NOW() WHERE id = $1', [exist.id]);
    } else if (exist) {
      await client.query('UPDATE purchase_orders SET payload = $2, line_count = $3, supplier_name = $4, total_amount = 0, deleted_at = NULL, created_at = $5, processed = $6 WHERE id = $1', [exist.id, JSON.stringify(payload), lines.length, payload.supplierName, `${date} 09:00:00`, processed ? JSON.stringify(processed) : null]);
    } else {
      await client.query(`INSERT INTO purchase_orders (branch_id, order_year, order_month, seq, order_no, buyer_company, supplier_code, supplier_name, total_amount, line_count, payload, created_at)
        VALUES ($1,$2,$3,$4,$5,'','',$6,0,$7,$8,$9)`, [branchId, y, m, seq, orderNo, payload.supplierName, lines.length, JSON.stringify(payload), `${date} 09:00:00`]);
    }
    await client.query('DELETE FROM kitchen_orders WHERE branch_id = $1 AND order_no = $2', [branchId, orderNo]);
    if (lines.length > 0) {
      const r = await client.query(`INSERT INTO kitchen_orders (branch_id, order_no, order_date, delivery_date, supplier_name, file_name, uploaded_by, line_count)
        VALUES ($1,$2,$3,$3,$4,$5,$6,$7) RETURNING id`, [branchId, orderNo, date, `${d.title} (nội bộ)`, 'Phiếu đặt hàng trong app', who, lines.length]);
      await client.query(`INSERT INTO kitchen_order_lines (order_id, branch_id, line_no, group_name, code, name, unit, qty)
        SELECT $1, $2, * FROM unnest($3::int[], $4::text[], $5::text[], $6::text[], $7::text[], $8::numeric[])`,
      [r.rows[0].id, branchId, lines.map((_, i) => i + 1), lines.map((l) => l.group), lines.map((l) => l.materialId), lines.map((l) => l.name), lines.map((l) => l.unit), lines.map((l) => l.orderQty)]);
    }
  };

  // Lưu phiếu: chỉ lưu các mã có số lượng đặt > 0
  app.put('/api/dept-orders/:branchId/:dept/:date', wrap(async (req, res) => {
    if (!okDept(req, res)) return;
    const { branchId, dept, date } = req.params;
    if (!isDate(date)) return res.status(400).json({ success: false, message: 'Ngày không hợp lệ' });
    const who = (req.user && (req.user.fullName || req.user.username)) || '';
    const cat = new Map((await catalog(branchId, dept)).map((x) => [x.materialId, x]));
    const incoming = (Array.isArray(req.body.lines) ? req.body.lines : []).slice(0, 3000);
    const lines = [];
    const dup = new Set();
    for (const l of incoming) {
      const id = s(l.materialId, 50); const qty = n0(l.orderQty);
      if (!id || qty <= 0 || dup.has(id)) continue;
      dup.add(id);
      const m = cat.get(id) || { name: s(l.name, 255), unit: s(l.unit, 40), spec: s(l.spec, 160), group: s(l.group, 120) };
      lines.push({ materialId: id, name: m.name, unit: m.unit, spec: m.spec || '', group: m.group || NO_GROUP, stockQty: l.stockQty === '' || l.stockQty == null ? null : n0(l.stockQty), orderQty: qty, note: s(l.note, 300) });
    }
    // Mỗi lần bấm Lưu trên phiếu mới = một đơn mới; chỉ khi mở "Sửa phiếu" (có id) mới ghi vào đơn cũ.
    // clientKey chống tạo trùng khi mạng lỗi và nhân viên bấm Lưu lại.
    const editId = Number(req.body.id) || 0;
    const clientKey = s(req.body.clientKey, 40) || null;
    if (lines.length === 0) return res.status(400).json({ success: false, message: editId ? 'Phiếu không còn mặt hàng nào. Muốn hủy phiếu, hãy dùng nút Xóa.' : 'Chưa nhập số lượng đặt cho mặt hàng nào' });
    const client = await pool.connect();
    let order;
    try {
      await client.query('BEGIN');
      let o = await findOrder(client, branchId, dept, editId);
      if (editId && !o) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, message: 'Phiếu này không còn (có thể đã bị xóa)' }); }
      if (!o && clientKey) o = (await client.query(`SELECT *, to_char(order_date, 'YYYY-MM-DD') AS d FROM dept_orders WHERE branch_id = $1 AND dept = $2 AND client_key = $3`, [branchId, dept, clientKey])).rows[0] || null;
      if (o) {
        order = { id: o.id, dept, date: o.d, seq: o.order_seq, orderNo: o.order_no };
        await client.query('UPDATE dept_orders SET submitted_at = NOW(), updated_at = NOW() WHERE id = $1', [o.id]);
      } else {
        const num = await nextNumber(client, branchId, dept, date);
        const ins = await client.query(`INSERT INTO dept_orders (branch_id, dept, order_date, order_no, order_seq, client_key, created_by, staff_name, status, submitted_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'saved', NOW()) RETURNING id`, [branchId, dept, date, num.orderNo, num.seq, clientKey, (req.user && req.user.username) || '', who]);
        order = { id: ins.rows[0].id, dept, date, seq: num.seq, orderNo: num.orderNo };
      }
      if (req.body.note !== undefined) await client.query('UPDATE dept_orders SET note = $2 WHERE id = $1', [order.id, s(req.body.note, 500)]);
      await client.query('DELETE FROM dept_order_qty WHERE order_id = $1', [order.id]);
      for (const l of lines) {
        await client.query('INSERT INTO dept_order_qty (order_id, material_id, group_name, name, spec, unit, stock_qty, order_qty, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [order.id, l.materialId, l.group, l.name, l.spec, l.unit, l.stockQty, l.orderQty, l.note]);
      }
      await mirror(client, branchId, order, lines, who);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
    res.json({ success: true, message: `Đã lưu phiếu ${order.orderNo} (${lines.length} mặt hàng) — đã cộng vào các báo cáo đặt hàng và Kế hoạch mua`, data: { id: order.id, orderNo: order.orderNo, date: order.date } });
  }));

  // Xóa cả phiếu (kèm dòng đơn trong Sổ theo dõi đơn đặt hàng / Theo dõi giao hàng Bếp). Quyền xóa kiểm tra ở middleware (admin hoặc tài khoản được cấp "Được xóa dữ liệu")
  app.delete('/api/dept-orders/order/:branchId/:id', wrap(async (req, res) => {
    const { branchId } = req.params;
    const client = await pool.connect();
    let o;
    try {
      await client.query('BEGIN');
      o = (await client.query(`SELECT *, to_char(order_date, 'YYYY-MM-DD') AS d FROM dept_orders WHERE id = $1 AND branch_id = $2 FOR UPDATE`, [Number(req.params.id) || 0, branchId])).rows[0];
      if (!o) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, message: 'Không tìm thấy phiếu' }); }
      await client.query('DELETE FROM dept_orders WHERE id = $1', [o.id]); // dòng hàng xóa theo (ON DELETE CASCADE)
      await mirror(client, branchId, { dept: o.dept, date: o.d, seq: o.order_seq, orderNo: o.order_no }, [], (req.user && req.user.fullName) || '');
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
    res.json({ success: true, message: `Đã xóa phiếu ${o.order_no} và các dòng tương ứng trong báo cáo đặt hàng` });
  }));
}

module.exports = { register, init, deptQtyByMaterial, cycleResolver, DEPTS };
