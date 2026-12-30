// Thu mua gom hàng các bộ phận đặt (phiếu Bếp / Vận hành) thành đơn đặt hàng theo nhà cung cấp.
// Mỗi đơn NCC ghi lại đã lấy bao nhiêu từ từng phiếu (supplier_order_sources) nên không đặt trùng; xóa đơn NCC thì số lượng được trả về "cần đặt".
const { cycleResolver } = require('./deptOrders');
const { isSuspect } = require('./priceAlerts');

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const s = (v, max) => String(v == null ? '' : v).trim().substring(0, max);
const round = (n) => Math.round(n * 10000) / 10000;
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

// Mã chi nhánh trong số đơn (NCC-HN-1/12-2026) để phân biệt đơn giữa các chi nhánh
const BRANCH_CODE = { CN_HANOI: 'HN', '91PVC': 'PVC', '110TDX': 'TDX' };
const branchCode = (id) => BRANCH_CODE[id] || String(id).replace(/[^A-Za-z0-9]/g, '').substring(0, 8).toUpperCase();

async function init(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS supplier_orders (
    id SERIAL PRIMARY KEY, branch_id VARCHAR(50) NOT NULL, order_no VARCHAR(30) NOT NULL, supplier_name VARCHAR(255) NOT NULL, order_date DATE NOT NULL,
    created_by VARCHAR(120), created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS supplier_order_lines (
    order_id INT NOT NULL REFERENCES supplier_orders(id) ON DELETE CASCADE, line_no INT NOT NULL, item_code VARCHAR(100), name VARCHAR(255), unit VARCHAR(40),
    qty NUMERIC(18,4), note VARCHAR(600), from_orders VARCHAR(600), PRIMARY KEY (order_id, line_no)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS supplier_order_sources (
    order_id INT NOT NULL REFERENCES supplier_orders(id) ON DELETE CASCADE, dept_order_id INT NOT NULL, material_id VARCHAR(50) NOT NULL, qty NUMERIC(18,4) NOT NULL
  )`);
  await pool.query('ALTER TABLE supplier_orders ALTER COLUMN order_no TYPE VARCHAR(30)');
  await pool.query('ALTER TABLE supplier_order_lines ADD COLUMN IF NOT EXISTS price NUMERIC(18,2)'); // đơn giá theo ĐVT đặt: giá mua gần nhất, thu mua sửa được
  await pool.query('CREATE INDEX IF NOT EXISTS idx_supplier_order_sources ON supplier_order_sources (dept_order_id, material_id)');
  await pool.query(`CREATE TABLE IF NOT EXISTS dept_order_counter (
    branch_id VARCHAR(50) NOT NULL, dept VARCHAR(20) NOT NULL, ym VARCHAR(7) NOT NULL, last_no INT NOT NULL, PRIMARY KEY (branch_id, dept, ym)
  )`);
}

// Các dòng hàng bộ phận đã đặt, kèm số đã lên đơn NCC và trạng thái thu mua đánh dấu
async function deptLines(db, branchId, where, params) {
  const rows = (await db.query(`SELECT o.id AS oid, o.order_no, o.dept, l.material_id, l.name, l.unit, l.group_name, l.order_qty, l.note, p.processed,
      COALESCE((SELECT SUM(x.qty) FROM supplier_order_sources x WHERE x.dept_order_id = o.id AND x.material_id = l.material_id), 0) AS sent
    FROM dept_orders o JOIN dept_order_qty l ON l.order_id = o.id
    LEFT JOIN purchase_orders p ON p.branch_id = o.branch_id AND p.order_no = o.order_no AND p.deleted_at IS NULL
    WHERE o.branch_id = $1 AND COALESCE(l.order_qty, 0) > 0 AND ${where} ORDER BY o.order_date, o.id`, [branchId, ...params])).rows;
  const cycleOf = await cycleResolver(db, branchId);
  return rows.map((r) => {
    const cycle = cycleOf({ code: r.material_id, group: r.group_name, name: r.name }, r.dept);
    const qty = Number(r.order_qty); const sent = Number(r.sent);
    const mark = (r.processed || {})[cycle];
    // đã được thu mua đánh dấu xử lý bằng tay (không qua đơn NCC) thì không cần đặt nữa
    const pending = mark && mark.src !== 'ncc' ? 0 : Math.max(0, round(qty - sent));
    return { oid: r.oid, orderNo: r.order_no, dept: r.dept, materialId: r.material_id, name: r.name, unit: r.unit || '', group: r.group_name || '', note: r.note || '', cycle, qty, sent, pending };
  });
}

// Đơn đặt hàng Bếp/VH: chu kỳ nào mọi dòng đã lên đơn NCC thì tự đánh dấu "đã xử lý"; hủy đơn NCC thì bỏ dấu đó
async function syncProcessed(db, branchId, deptOrderIds, by) {
  if (!deptOrderIds.length) return;
  const lines = await deptLines(db, branchId, 'o.id = ANY($2::int[])', [deptOrderIds]);
  const byOrder = new Map();
  lines.forEach((l) => { const m = byOrder.get(l.orderNo) || {}; m[l.cycle] = (m[l.cycle] !== false) && l.sent >= l.qty; byOrder.set(l.orderNo, m); });
  for (const [orderNo, cycles] of byOrder) {
    const p = (await db.query('SELECT id, processed FROM purchase_orders WHERE branch_id = $1 AND order_no = $2 AND deleted_at IS NULL FOR UPDATE', [branchId, orderNo])).rows[0];
    if (!p) continue;
    const next = { ...(p.processed || {}) };
    Object.entries(cycles).forEach(([c, full]) => {
      if (full && !next[c]) next[c] = { by, at: new Date().toISOString(), src: 'ncc' };
      if (!full && next[c] && next[c].src === 'ncc') delete next[c];
    });
    await db.query('UPDATE purchase_orders SET processed = $2 WHERE id = $1', [p.id, JSON.stringify(next)]);
  }
}

async function pendingItems(db, branchId, from, to) {
  const lines = await deptLines(db, branchId, 'o.order_date BETWEEN $2 AND $3', [from, to]);
  const map = new Map();
  lines.forEach((l) => {
    const key = `${l.materialId}|${l.unit}`;
    const a = map.get(key) || { key, materialId: l.materialId, name: l.name, unit: l.unit, group: l.group, cycle: l.cycle, kitchen: 0, ops: 0, total: 0, sent: 0, pending: 0, notes: [], sources: [] };
    a[l.dept] = round(a[l.dept] + l.qty); a.total = round(a.total + l.qty); a.sent = round(a.sent + l.sent); a.pending = round(a.pending + l.pending);
    if (l.note && !a.notes.includes(`${l.orderNo}: ${l.note}`)) a.notes.push(`${l.orderNo}: ${l.note}`);
    if (l.pending > 0) a.sources.push({ oid: l.oid, orderNo: l.orderNo, materialId: l.materialId, qty: l.pending });
    map.set(key, a);
  });
  // nhà cung cấp mặc định: lần mua gần nhất; chưa từng mua thì lấy NCC đã chọn ở đơn NCC gần nhất
  const last = new Map((await db.query(`SELECT DISTINCT ON (item_code) item_code, supplier_name, to_char(purchase_date, 'DD/MM/YYYY') AS d FROM supplier_purchases
    WHERE branch_id = $1 AND COALESCE(supplier_name, '') <> '' ORDER BY item_code, purchase_date DESC`, [branchId])).rows.map((r) => [r.item_code, r]));
  const chosen = new Map((await db.query(`SELECT DISTINCT ON (l.item_code) l.item_code, o.supplier_name FROM supplier_order_lines l JOIN supplier_orders o ON o.id = l.order_id
    WHERE o.branch_id = $1 ORDER BY l.item_code, o.id DESC`, [branchId])).rows.map((r) => [r.item_code, r.supplier_name]));
  return Array.from(map.values()).map((a) => {
    const p = last.get(a.materialId);
    return { ...a, supplier: p ? p.supplier_name : chosen.get(a.materialId) || '', lastBought: p ? p.d : '' };
  }).sort((a, b) => a.group.localeCompare(b.group, 'vi') || a.name.localeCompare(b.name, 'vi'));
}

// Giá mua gần nhất theo đơn vị đặt: ưu tiên đúng nhà cung cấp, bỏ qua giá nghi nhập sai
async function latestPrices(db, branchId, supplier, lines) {
  const rows = (await db.query(`SELECT p.item_code, p.supplier_name, p.unit_name, p.unit_price, to_char(p.purchase_date, 'DD/MM/YYYY') AS d, COALESCE(NULLIF(c.ratio, 0), 1) AS ratio, c.large_unit
    FROM supplier_purchases p LEFT JOIN unit_conversions c ON c.branch_id = p.branch_id AND c.item_code = p.item_code
    WHERE p.branch_id = $1 AND p.item_code = ANY($2::text[]) AND p.unit_price > 0 ORDER BY p.purchase_date DESC`, [branchId, lines.map((l) => l.code)])).rows;
  return lines.map((l) => {
    const hist = rows.filter((r) => r.item_code === l.code);
    if (!hist.length) return null;
    const large = hist.map((r) => Number(r.unit_price) * Number(r.ratio)).sort((a, b) => a - b);
    const median = large[Math.floor(large.length / 2)];
    const good = hist.filter((r) => !isSuspect(Number(r.unit_price) * Number(r.ratio), median, hist.length));
    const r = good.find((x) => x.supplier_name === supplier) || good[0] || hist[0];
    const unit = String(l.unit || '').toLowerCase();
    const perSmall = unit && unit === String(r.unit_name || '').toLowerCase() && unit !== String(r.large_unit || '').toLowerCase();
    return { price: Math.round(Number(r.unit_price) * (perSmall ? 1 : Number(r.ratio))), from: `${r.d} · ${r.supplier_name}` };
  });
}

function register(app, pool) {
  init(pool).catch((e) => console.error('Supplier orders init error:', e.message));
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { console.error('Supplier orders error:', e); res.status(500).json({ success: false, message: e.message }); } };

  app.get('/api/supplier-orders/pending/:branchId', wrap(async (req, res) => {
    const { from, to } = req.query;
    if (!isDate(from) || !isDate(to)) return res.status(400).json({ success: false, message: 'Ngày không hợp lệ' });
    const items = await pendingItems(pool, req.params.branchId, from, to);
    const suppliers = (await pool.query(`SELECT DISTINCT supplier_name FROM supplier_purchases WHERE branch_id = $1 AND COALESCE(supplier_name, '') <> '' ORDER BY 1`, [req.params.branchId])).rows.map((r) => r.supplier_name);
    res.json({ success: true, data: { items: items.map(({ sources, ...x }) => x), suppliers } });
  }));

  // Tạo đơn: mỗi nhà cung cấp một đơn, gồm các mặt hàng được chọn (số lượng = phần còn cần đặt, tính lại ở máy chủ)
  app.post('/api/supplier-orders/:branchId', wrap(async (req, res) => {
    const { branchId } = req.params;
    const { from, to } = req.body || {};
    if (!isDate(from) || !isDate(to)) return res.status(400).json({ success: false, message: 'Ngày không hợp lệ' });
    const chosen = new Map((Array.isArray(req.body.items) ? req.body.items : []).slice(0, 3000).map((x) => [String(x.key), s(x.supplier, 255)]));
    if (chosen.size === 0) return res.status(400).json({ success: false, message: 'Chưa chọn mặt hàng nào' });
    const who = (req.user && (req.user.fullName || req.user.username)) || '';
    const client = await pool.connect();
    const made = [];
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`supplier-order:${branchId}`]); // hai người bấm cùng lúc không tạo trùng
      const items = (await pendingItems(client, branchId, from, to)).filter((x) => chosen.has(x.key) && x.pending > 0);
      const missing = items.filter((x) => !chosen.get(x.key));
      if (missing.length) { await client.query('ROLLBACK'); return res.status(400).json({ success: false, message: `Còn ${missing.length} mặt hàng chưa có nhà cung cấp (vd: ${missing.slice(0, 3).map((x) => x.name).join(', ')})` }); }
      if (!items.length) { await client.query('ROLLBACK'); return res.status(400).json({ success: false, message: 'Các mặt hàng này đã được lên đơn rồi' }); }
      const bySupplier = new Map();
      items.forEach((x) => { const name = chosen.get(x.key); if (!bySupplier.has(name)) bySupplier.set(name, []); bySupplier.get(name).push(x); });
      const date = today(); const ym = date.substring(0, 7);
      for (const [supplier, list] of bySupplier) {
        const n = (await client.query(`INSERT INTO dept_order_counter (branch_id, dept, ym, last_no) VALUES ($1,'ncc',$2,1)
          ON CONFLICT (branch_id, dept, ym) DO UPDATE SET last_no = dept_order_counter.last_no + 1 RETURNING last_no`, [branchId, ym])).rows[0].last_no;
        const orderNo = `NCC-${branchCode(branchId)}-${n}/${ym.substring(5)}-${ym.substring(0, 4)}`;
        const id = (await client.query('INSERT INTO supplier_orders (branch_id, order_no, supplier_name, order_date, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [branchId, orderNo, supplier, date, who])).rows[0].id;
        let i = 0;
        const prices = await latestPrices(client, branchId, supplier, list.map((x) => ({ code: x.materialId, unit: x.unit })));
        for (const x of list) {
          i += 1;
          await client.query('INSERT INTO supplier_order_lines (order_id, line_no, item_code, name, unit, qty, note, from_orders, price) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
            [id, i, x.materialId, x.name, x.unit, x.pending, s(x.notes.join('; '), 600), s(Array.from(new Set(x.sources.map((y) => y.orderNo))).join(', '), 600), prices[i - 1] ? prices[i - 1].price : null]);
          for (const src of x.sources) await client.query('INSERT INTO supplier_order_sources (order_id, dept_order_id, material_id, qty) VALUES ($1,$2,$3,$4)', [id, src.oid, src.materialId, src.qty]);
        }
        made.push({ id, orderNo, supplier, lines: list.length });
      }
      await syncProcessed(client, branchId, Array.from(new Set(items.flatMap((x) => x.sources.map((y) => y.oid)))), who);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
    res.json({ success: true, message: `Đã tạo ${made.length} đơn đặt hàng: ${made.map((m) => `${m.orderNo} (${m.supplier})`).join('; ')}`, data: made });
  }));

  app.get('/api/supplier-orders/:branchId', wrap(async (req, res) => {
    const from = isDate(req.query.from) ? req.query.from : '1970-01-01';
    const to = isDate(req.query.to) ? req.query.to : '2999-12-31';
    const rows = (await pool.query(`SELECT o.id, o.order_no, o.supplier_name, to_char(o.order_date, 'YYYY-MM-DD') AS d, o.created_by,
      (SELECT COUNT(*) FROM supplier_order_lines l WHERE l.order_id = o.id) AS lines,
      (SELECT COALESCE(SUM(l.qty * l.price), 0) FROM supplier_order_lines l WHERE l.order_id = o.id) AS total FROM supplier_orders o
      WHERE o.branch_id = $1 AND o.order_date BETWEEN $2 AND $3 ORDER BY o.id DESC LIMIT 500`, [req.params.branchId, from, to])).rows;
    res.json({ success: true, data: rows.map((r) => ({ id: r.id, orderNo: r.order_no, supplier: r.supplier_name, date: r.d, by: r.created_by || '', lines: Number(r.lines), total: Number(r.total) })) });
  }));

  app.get('/api/supplier-orders/:branchId/:id', wrap(async (req, res) => {
    const o = (await pool.query(`SELECT id, order_no, supplier_name, to_char(order_date, 'YYYY-MM-DD') AS d, created_by FROM supplier_orders WHERE id = $1 AND branch_id = $2`, [Number(req.params.id) || 0, req.params.branchId])).rows[0];
    if (!o) return res.status(404).json({ success: false, message: 'Không tìm thấy đơn' });
    const lines = (await pool.query('SELECT line_no, item_code, name, unit, qty, note, from_orders, price FROM supplier_order_lines WHERE order_id = $1 ORDER BY line_no', [o.id])).rows;
    // đơn chưa có giá (hoặc mặt hàng chưa từng mua) thì gợi ý theo lần mua gần nhất
    const hint = await latestPrices(pool, req.params.branchId, o.supplier_name, lines.map((l) => ({ code: l.item_code, unit: l.unit })));
    res.json({ success: true, data: { id: o.id, orderNo: o.order_no, supplier: o.supplier_name, date: o.d, by: o.created_by || '', lines: lines.map((l, i) => ({ line: l.line_no, price: l.price !== null ? Number(l.price) : hint[i] ? hint[i].price : '', priceFrom: hint[i] ? hint[i].from : '', code: String(l.item_code || '').replace(/^CK:/, ''), name: l.name, unit: l.unit || '', qty: Number(l.qty), note: l.note || '', from: l.from_orders || '' })) } });
  }));

  // Thu mua sửa đơn giá trên đơn (không đổi số liệu mua hàng thực tế)
  app.put('/api/supplier-orders/:branchId/:id/prices', wrap(async (req, res) => {
    const o = (await pool.query('SELECT id FROM supplier_orders WHERE id = $1 AND branch_id = $2', [Number(req.params.id) || 0, req.params.branchId])).rows[0];
    if (!o) return res.status(404).json({ success: false, message: 'Không tìm thấy đơn' });
    const list = (Array.isArray(req.body.prices) ? req.body.prices : []).slice(0, 3000);
    for (const x of list) {
      const price = x.price === '' || x.price === null ? null : Number(x.price);
      if (price !== null && !(price >= 0 && price < 1e12)) return res.status(400).json({ success: false, message: 'Đơn giá không hợp lệ' });
      await pool.query('UPDATE supplier_order_lines SET price = $3 WHERE order_id = $1 AND line_no = $2', [o.id, Number(x.line) || 0, price]);
    }
    res.json({ success: true, message: 'Đã lưu đơn giá' });
  }));

  app.delete('/api/supplier-orders/:branchId/:id', wrap(async (req, res) => {
    const { branchId } = req.params;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const o = (await client.query('SELECT id, order_no FROM supplier_orders WHERE id = $1 AND branch_id = $2 FOR UPDATE', [Number(req.params.id) || 0, branchId])).rows[0];
      if (!o) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, message: 'Không tìm thấy đơn' }); }
      const ids = (await client.query('SELECT DISTINCT dept_order_id FROM supplier_order_sources WHERE order_id = $1', [o.id])).rows.map((r) => r.dept_order_id);
      await client.query('DELETE FROM supplier_orders WHERE id = $1', [o.id]);
      await syncProcessed(client, branchId, ids, '');
      await client.query('COMMIT');
      res.json({ success: true, message: `Đã xóa đơn ${o.order_no}; số lượng được trả về mục cần đặt` });
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
  }));
}

module.exports = { register };
