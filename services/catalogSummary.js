// Tổng hợp danh sách sản phẩm (NVL / hàng hóa / CCDC) của các chi nhánh. Tính trực tiếp từ dữ liệu đang có
// (tồn kho + mua hàng đồng bộ từ CUKCUK, NVL trong app) nên tự cập nhật sau mỗi lần đồng bộ.
const { warmGroupContext, materialGroupOf, itemGroupOf, cukcukGroupMap, NO_GROUP } = require('./itemGroup');

const nz = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const nameKey = (t) => String(t || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

// Nhóm hàng lớn, suy ra từ loại hàng + nhóm CUKCUK
function mainGroup(type, category, name) {
  if (type === 'ccdc') return 'CCDC - Vật tư';
  if (type === 'drink') return 'Đồ uống';
  for (const t of [nz(category), nz(name)]) {
    if (/dong lanh|frozen/.test(t)) return 'Đông lạnh';
    if (/\bkho\b|gia vi|do hop|dau an|\bbot\b|\bgao\b/.test(t)) return 'Hàng khô';
    if (/\btuoi\b|rau|cu qua|trai cay|hai san|thit|\bca\b|tom|muc|trung|sua|nam/.test(t)) return 'Hàng tươi';
  }
  return 'Thực phẩm khác';
}

async function branchItems(pool, branchId) {
  await warmGroupContext(pool, branchId);
  const out = []; const have = new Set();
  const stock = (await pool.query(`SELECT x.item_code, x.item_name, x.category_name, x.unit_name, c.large_unit, c.small_unit, c.ratio
    FROM (SELECT DISTINCT ON (item_code) item_code, item_name, category_name, unit_name FROM (
      SELECT item_code, item_name, category_name, unit_name, 0 AS pri, stock_date AS d FROM cukcuk_stock_daily WHERE branch_id = $1
      UNION ALL SELECT item_code, item_name, '' AS category_name, unit_name, 1 AS pri, purchase_date AS d FROM supplier_purchases WHERE branch_id = $1
    ) u ORDER BY item_code, pri, d DESC) x LEFT JOIN unit_conversions c ON c.branch_id = $1 AND c.item_code = x.item_code`, [branchId])).rows;
  stock.forEach((r) => {
    have.add(r.item_code);
    const k = Number(r.ratio) || 0;
    out.push({ code: r.item_code, name: r.item_name, category: String(r.category_name || '').trim(), unit: r.large_unit || r.unit_name || '',
      spec: k > 1 && r.small_unit && r.large_unit ? `${k.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ${r.small_unit}/${r.large_unit}` : '',
      type: itemGroupOf(r.item_code, r.item_name, r.category_name) });
  });
  const groupOf = await cukcukGroupMap(pool, branchId);
  const mapped = new Set((await pool.query('SELECT material_id FROM stock_code_map WHERE branch_id = $1 AND material_id IS NOT NULL', [branchId])).rows.map((r) => r.material_id));
  (await pool.query('SELECT material_id, material_name, unit_purchase, unit_recipe, conversion_rate, sub_group FROM raw_materials WHERE branch_id = $1', [branchId])).rows.forEach((r) => {
    if (have.has(r.material_id) || mapped.has(r.material_id)) return;
    const k = Number(r.conversion_rate) || 0;
    const g = groupOf(r.material_id);
    out.push({ code: r.material_id, name: r.material_name, category: g === NO_GROUP ? '' : g, unit: r.unit_purchase || '',
      spec: k > 1 && r.unit_recipe && r.unit_purchase && r.unit_recipe !== r.unit_purchase ? `${k.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ${r.unit_recipe}/${r.unit_purchase}` : '',
      type: materialGroupOf(r.material_id, r.material_name, r.sub_group, branchId) });
  });
  return out.filter((x) => x.name && !/ban thanh pham|\bbtp\b/.test(nz(x.category)));
}

function register(app, pool) {
  app.get('/api/catalog-summary', async (req, res) => {
    try {
      let branches = (await pool.query('SELECT branch_id, branch_name FROM branches WHERE is_active = TRUE ORDER BY branch_name')).rows;
      if (req.user && req.user.role !== 'admin') branches = branches.filter((b) => (req.user.branchIds || []).includes(b.branch_id));
      const map = new Map();
      const counts = {};
      for (const b of branches) {
        for (const it of await branchItems(pool, b.branch_id)) {
          const key = nameKey(it.name); // cùng tên = cùng sản phẩm, dù mã ở mỗi chi nhánh có thể khác nhau
          const p = map.get(key) || { name: it.name.trim(), category: '', unit: '', spec: '', type: it.type, codes: {} };
          p.category = p.category || it.category; p.unit = p.unit || it.unit; p.spec = p.spec || it.spec;
          if (!p.codes[b.branch_id]) { p.codes[b.branch_id] = it.code; counts[b.branch_id] = (counts[b.branch_id] || 0) + 1; }
          map.set(key, p);
        }
      }
      const rows = Array.from(map.values()).map((p) => ({ name: p.name, group: mainGroup(p.type, p.category, p.name), subGroup: p.category || NO_GROUP, unit: p.unit, spec: p.spec, type: p.type, codes: p.codes, used: Object.keys(p.codes).length }))
        .sort((a, b) => a.group.localeCompare(b.group, 'vi') || a.subGroup.localeCompare(b.subGroup, 'vi') || a.name.localeCompare(b.name, 'vi'));
      res.json({ success: true, data: { branches: branches.map((b) => ({ id: b.branch_id, name: b.branch_name, count: counts[b.branch_id] || 0 })), rows, total: rows.length, common: branches.length > 1 ? rows.filter((r) => r.used === branches.length).length : 0 } });
    } catch (e) {
      console.error('Catalog summary error:', e);
      res.status(500).json({ success: false, message: e.message });
    }
  });
}

module.exports = { register };
