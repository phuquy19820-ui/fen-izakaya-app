// Phiếu đặt hàng hằng ngày của Bếp và Vận hành: mẫu phiếu (nhóm - tên hàng - quy cách - ĐVT) do Quản lý thiết lập,
// nhân viên nhập Số lượng TỒN và Số lượng ĐẶT mỗi ngày, Trưởng bộ phận duyệt; số lượng đặt tự cộng vào Kế hoạch mua.

const { cukcukGroupMap } = require('./itemGroup');

const DEPTS = { kitchen: 'Đơn đặt hàng Bếp', ops: 'Đơn đặt hàng Vận hành' };
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const isManager = (u) => !!u && (u.role === 'admin' || u.role === 'manager');
const n0 = (v) => { const x = Number(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(x) ? x : 0; };
const s = (v, max) => String(v == null ? '' : v).trim().substring(0, max);

async function init(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS dept_order_items (
    id SERIAL PRIMARY KEY, branch_id VARCHAR(50) NOT NULL, dept VARCHAR(20) NOT NULL, group_name VARCHAR(120) NOT NULL DEFAULT '',
    group_sort INT DEFAULT 0, sort INT DEFAULT 0, material_id VARCHAR(50), name VARCHAR(255) NOT NULL, spec VARCHAR(160) DEFAULT '', unit VARCHAR(40) DEFAULT ''
  )`);
  await pool.query('CREATE INDEX IF NOT EXISTS idx_dept_items ON dept_order_items (branch_id, dept)');
  await pool.query(`CREATE TABLE IF NOT EXISTS dept_orders (
    id SERIAL PRIMARY KEY, branch_id VARCHAR(50) NOT NULL, dept VARCHAR(20) NOT NULL, order_date DATE NOT NULL, status VARCHAR(12) NOT NULL DEFAULT 'draft',
    note VARCHAR(500) DEFAULT '', created_by VARCHAR(80), staff_name VARCHAR(120), submitted_at TIMESTAMP, approved_by VARCHAR(120), approved_at TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, UNIQUE (branch_id, dept, order_date)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS dept_order_lines (
    order_id INT NOT NULL REFERENCES dept_orders(id) ON DELETE CASCADE, item_id INT NOT NULL, material_id VARCHAR(50), group_name VARCHAR(120),
    name VARCHAR(255), spec VARCHAR(160), unit VARCHAR(40), stock_qty NUMERIC(18,4), order_qty NUMERIC(18,4), PRIMARY KEY (order_id, item_id)
  )`);
}

// Tổng số lượng Bếp / Vận hành đã đặt (đơn đã gửi hoặc đã duyệt) theo NVL trong một khoảng ngày — dùng cho Kế hoạch mua
async function deptQtyByMaterial(pool, branchId, from, to) {
  if (!isDate(from) || !isDate(to)) return new Map();
  const r = await pool.query(`SELECT l.material_id, o.dept, SUM(l.order_qty) AS qty FROM dept_order_lines l JOIN dept_orders o ON o.id = l.order_id
    WHERE o.branch_id = $1 AND o.order_date BETWEEN $2 AND $3 AND o.status IN ('submitted', 'approved') AND l.material_id IS NOT NULL AND COALESCE(l.order_qty, 0) > 0
    GROUP BY l.material_id, o.dept`, [branchId, from, to]);
  const m = new Map();
  r.rows.forEach((x) => { const a = m.get(x.material_id) || { total: 0, kitchen: 0, ops: 0 }; const q = Number(x.qty) || 0; a.total += q; a[x.dept] = (a[x.dept] || 0) + q; m.set(x.material_id, a); });
  return m;
}

function register(app, pool) {
  init(pool).catch((e) => console.error('Dept orders init error:', e.message));
  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { console.error('Dept orders error:', e); res.status(500).json({ success: false, message: e.message }); } };
  const okDept = (req, res) => { if (!DEPTS[req.params.dept]) { res.status(400).json({ success: false, message: 'Bộ phận không hợp lệ' }); return false; } return true; };

  const loadTemplate = async (branchId, dept) => {
    const rows = (await pool.query('SELECT * FROM dept_order_items WHERE branch_id = $1 AND dept = $2 ORDER BY group_sort, sort, id', [branchId, dept])).rows;
    const groups = []; const idx = new Map();
    rows.forEach((r) => {
      if (!idx.has(r.group_name)) { idx.set(r.group_name, groups.length); groups.push({ name: r.group_name, items: [] }); }
      groups[idx.get(r.group_name)].items.push({ id: r.id, materialId: r.material_id || '', name: r.name, spec: r.spec || '', unit: r.unit || '' });
    });
    return groups;
  };

  // Danh mục NVL để quản lý chọn vào mẫu
  app.get('/api/dept-orders/materials/:branchId', wrap(async (req, res) => {
    const groupOf = await cukcukGroupMap(pool, req.params.branchId);
    const rows = (await pool.query('SELECT material_id, material_name, unit_purchase FROM raw_materials WHERE branch_id = $1 ORDER BY material_name', [req.params.branchId])).rows;
    res.json({ success: true, data: rows.map((r) => ({ materialId: r.material_id, name: r.material_name, unit: r.unit_purchase || '', group: groupOf(r.material_id) })) });
  }));

  app.get('/api/dept-orders/template/:branchId/:dept', wrap(async (req, res) => {
    if (!okDept(req, res)) return;
    res.json({ success: true, data: { dept: req.params.dept, title: DEPTS[req.params.dept], groups: await loadTemplate(req.params.branchId, req.params.dept) } });
  }));

  // Thiết lập mẫu: chỉ Quản lý / Admin
  app.put('/api/dept-orders/template/:branchId/:dept', wrap(async (req, res) => {
    if (!okDept(req, res)) return;
    if (!isManager(req.user)) return res.status(403).json({ success: false, message: 'Chỉ Quản lý/Admin được thiết lập mẫu phiếu' });
    const groups = Array.isArray(req.body.groups) ? req.body.groups : [];
    const { branchId, dept } = req.params;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const keep = [];
      let gi = 0; let total = 0;
      for (const g of groups.slice(0, 40)) {
        const gname = s(g.name, 120); gi++;
        let k = 0;
        for (const it of (Array.isArray(g.items) ? g.items : []).slice(0, 300)) {
          const name = s(it.name, 255); if (!name) continue;
          k++; total++;
          if (it.id) {
            const u = await client.query('UPDATE dept_order_items SET group_name=$4, group_sort=$5, sort=$6, material_id=$7, name=$8, spec=$9, unit=$10 WHERE id=$1 AND branch_id=$2 AND dept=$3 RETURNING id',
              [it.id, branchId, dept, gname, gi, k, s(it.materialId, 50) || null, name, s(it.spec, 160), s(it.unit, 40)]);
            if (u.rows[0]) { keep.push(u.rows[0].id); continue; }
          }
          const ins = await client.query('INSERT INTO dept_order_items (branch_id, dept, group_name, group_sort, sort, material_id, name, spec, unit) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
            [branchId, dept, gname, gi, k, s(it.materialId, 50) || null, name, s(it.spec, 160), s(it.unit, 40)]);
          keep.push(ins.rows[0].id);
        }
      }
      await client.query('DELETE FROM dept_order_items WHERE branch_id = $1 AND dept = $2 AND NOT (id = ANY($3::int[]))', [branchId, dept, keep]);
      await client.query('COMMIT');
      res.json({ success: true, message: `Đã lưu mẫu phiếu (${gi} nhóm, ${total} mặt hàng)`, data: { groups: await loadTemplate(branchId, dept) } });
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }));

  const loadOrder = async (branchId, dept, date) => {
    const groups = await loadTemplate(branchId, dept);
    const o = (await pool.query("SELECT *, to_char(order_date, 'YYYY-MM-DD') AS d FROM dept_orders WHERE branch_id = $1 AND dept = $2 AND order_date = $3", [branchId, dept, date])).rows[0] || null;
    const lines = o ? (await pool.query('SELECT * FROM dept_order_lines WHERE order_id = $1', [o.id])).rows : [];
    const byItem = new Map(lines.map((l) => [l.item_id, l]));
    const seen = new Set();
    groups.forEach((g) => g.items.forEach((it) => {
      seen.add(it.id);
      const l = byItem.get(it.id);
      it.stockQty = l && l.stock_qty !== null ? Number(l.stock_qty) : ''; it.orderQty = l && l.order_qty !== null ? Number(l.order_qty) : '';
    }));
    // mặt hàng đã bỏ khỏi mẫu nhưng đơn đã đặt thì vẫn giữ lại để không mất số liệu
    lines.filter((l) => !seen.has(l.item_id) && Number(l.order_qty) > 0).forEach((l) => {
      let g = groups.find((x) => x.name === (l.group_name || ''));
      if (!g) { g = { name: l.group_name || '', items: [] }; groups.push(g); }
      g.items.push({ id: l.item_id, materialId: l.material_id || '', name: l.name, spec: l.spec || '', unit: l.unit || '', stockQty: l.stock_qty !== null ? Number(l.stock_qty) : '', orderQty: Number(l.order_qty), removed: true });
    });
    return { dept, title: DEPTS[dept], date, status: o ? o.status : 'new', note: o ? o.note : '', staffName: o ? o.staff_name || o.created_by : '', approvedBy: o ? o.approved_by : '', approvedAt: o ? o.approved_at : null, submittedAt: o ? o.submitted_at : null, groups };
  };

  app.get('/api/dept-orders/summary/:branchId', wrap(async (req, res) => {
    const { branchId } = req.params;
    const from = isDate(req.query.from) ? req.query.from : new Date(Date.now() + 7 * 3600e3 - 6 * 86400e3).toISOString().slice(0, 10);
    const to = isDate(req.query.to) ? req.query.to : new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const orders = (await pool.query(`SELECT o.id, o.dept, to_char(o.order_date, 'YYYY-MM-DD') AS d, o.status, o.staff_name, o.created_by, o.approved_by,
      (SELECT COUNT(*) FROM dept_order_lines l WHERE l.order_id = o.id AND COALESCE(l.order_qty, 0) > 0) AS items
      FROM dept_orders o WHERE o.branch_id = $1 AND o.order_date BETWEEN $2 AND $3 ORDER BY o.order_date DESC, o.dept`, [branchId, from, to])).rows;
    const lines = (await pool.query(`SELECT l.material_id, l.name, l.unit, l.group_name, o.dept, SUM(l.order_qty) AS qty FROM dept_order_lines l JOIN dept_orders o ON o.id = l.order_id
      WHERE o.branch_id = $1 AND o.order_date BETWEEN $2 AND $3 AND o.status IN ('submitted', 'approved') AND COALESCE(l.order_qty, 0) > 0
      GROUP BY l.material_id, l.name, l.unit, l.group_name, o.dept ORDER BY l.group_name, l.name`, [branchId, from, to])).rows;
    res.json({ success: true, data: { from, to, orders: orders.map((o) => ({ id: o.id, dept: o.dept, date: o.d, status: o.status, staff: o.staff_name || o.created_by || '', approvedBy: o.approved_by || '', items: Number(o.items) })),
      items: lines.map((l) => ({ materialId: l.material_id || '', name: l.name, unit: l.unit || '', group: l.group_name || '', dept: l.dept, qty: Number(l.qty) })) } });
  }));

  app.get('/api/dept-orders/:branchId/:dept/:date', wrap(async (req, res) => {
    if (!okDept(req, res)) return;
    if (!isDate(req.params.date)) return res.status(400).json({ success: false, message: 'Ngày không hợp lệ' });
    res.json({ success: true, data: await loadOrder(req.params.branchId, req.params.dept, req.params.date) });
  }));

  // action: save (lưu nháp) | submit (gửi) | approve (Trưởng bộ phận duyệt) | reopen (mở lại để sửa)
  app.put('/api/dept-orders/:branchId/:dept/:date', wrap(async (req, res) => {
    if (!okDept(req, res)) return;
    const { branchId, dept, date } = req.params;
    if (!isDate(date)) return res.status(400).json({ success: false, message: 'Ngày không hợp lệ' });
    const action = ['save', 'submit', 'approve', 'reopen'].includes(req.body.action) ? req.body.action : 'save';
    const cur = (await pool.query('SELECT * FROM dept_orders WHERE branch_id = $1 AND dept = $2 AND order_date = $3', [branchId, dept, date])).rows[0];
    const who = (req.user && (req.user.fullName || req.user.username)) || '';
    if ((action === 'approve' || action === 'reopen') && !isManager(req.user)) return res.status(403).json({ success: false, message: 'Chỉ Trưởng bộ phận/Quản lý/Admin được duyệt hoặc mở lại phiếu' });
    if (cur && cur.status === 'approved' && action !== 'reopen' && !isManager(req.user)) return res.status(400).json({ success: false, message: 'Phiếu đã được duyệt, cần Trưởng bộ phận mở lại mới sửa được' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const o = (await client.query(`INSERT INTO dept_orders (branch_id, dept, order_date, created_by, staff_name) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (branch_id, dept, order_date) DO UPDATE SET updated_at = NOW() RETURNING id, status`, [branchId, dept, date, (req.user && req.user.username) || '', who])).rows[0];
      if (action === 'save' || action === 'submit' || (action === 'approve' && Array.isArray(req.body.lines))) {
        const tpl = await loadTemplate(branchId, dept);
        const meta = new Map(); tpl.forEach((g) => g.items.forEach((it) => meta.set(it.id, { ...it, group: g.name })));
        const incoming = Array.isArray(req.body.lines) ? req.body.lines : [];
        await client.query('DELETE FROM dept_order_lines WHERE order_id = $1', [o.id]);
        for (const l of incoming.slice(0, 1000)) {
          const m = meta.get(Number(l.itemId)) || { materialId: l.materialId, name: l.name, spec: l.spec, unit: l.unit, group: l.group };
          const stock = l.stockQty === '' || l.stockQty == null ? null : n0(l.stockQty);
          const qty = l.orderQty === '' || l.orderQty == null ? null : n0(l.orderQty);
          if (stock === null && qty === null) continue;
          await client.query('INSERT INTO dept_order_lines (order_id, item_id, material_id, group_name, name, spec, unit, stock_qty, order_qty) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (order_id, item_id) DO NOTHING',
            [o.id, Number(l.itemId), s(m.materialId, 50) || null, s(m.group, 120), s(m.name, 255), s(m.spec, 160), s(m.unit, 40), stock, qty]);
        }
      }
      const note = req.body.note !== undefined ? s(req.body.note, 500) : null;
      if (action === 'submit') await client.query("UPDATE dept_orders SET status = 'submitted', submitted_at = NOW(), staff_name = $2, note = COALESCE($3, note), approved_by = NULL, approved_at = NULL, updated_at = NOW() WHERE id = $1", [o.id, who, note]);
      else if (action === 'approve') await client.query("UPDATE dept_orders SET status = 'approved', approved_by = $2, approved_at = NOW(), submitted_at = COALESCE(submitted_at, NOW()), note = COALESCE($3, note), updated_at = NOW() WHERE id = $1", [o.id, who, note]);
      else if (action === 'reopen') await client.query("UPDATE dept_orders SET status = 'draft', approved_by = NULL, approved_at = NULL, updated_at = NOW() WHERE id = $1", [o.id]);
      else await client.query("UPDATE dept_orders SET status = CASE WHEN status = 'new' THEN 'draft' ELSE status END, note = COALESCE($2, note), staff_name = $3, updated_at = NOW() WHERE id = $1", [o.id, note, who]);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
    const msg = { save: 'Đã lưu nháp', submit: 'Đã gửi phiếu đặt hàng (số lượng đặt được cộng vào Kế hoạch mua)', approve: 'Trưởng bộ phận đã duyệt phiếu', reopen: 'Đã mở lại phiếu để sửa' }[action];
    res.json({ success: true, message: msg, data: await loadOrder(branchId, dept, date) });
  }));
}

module.exports = { register, init, deptQtyByMaterial, DEPTS };
