// Cảnh báo giá mua bất thường (nhập sai số lượng / đơn vị, hoặc hàng khác quy cách):
// đơn giá của một lần mua cao gấp PRICE_FACTOR lần trở lên, hoặc chỉ bằng 1/PRICE_FACTOR giá giữa (trung vị) của chính mã hàng đó.
const PRICE_FACTOR = 2.5;
const MIN_HISTORY = 3; // mua ít hơn số lần này thì chưa đủ cơ sở so sánh
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const isSuspect = (price, median, n) => Number(n) >= MIN_HISTORY && price > 0 && median > 0 && (price >= median * PRICE_FACTOR || price <= median / PRICE_FACTOR);

function register(app, pool) {
  app.get('/api/price-alerts/:branchId', async (req, res) => {
    const from = isDate(req.query.from) ? req.query.from : '1970-01-01';
    const to = isDate(req.query.to) ? req.query.to : '2999-12-31';
    try {
      const rows = (await pool.query(`
        WITH base AS (
          SELECT p.purchase_date, p.ref_no, p.supplier_name, p.item_code, p.item_name, p.amount,
                 p.qty / COALESCE(NULLIF(c.ratio, 0), 1) AS qty_large, p.unit_price * COALESCE(NULLIF(c.ratio, 0), 1) AS price,
                 COALESCE(c.large_unit, p.unit_name) AS unit, p.qty AS qty_small, p.unit_name AS unit_small
          FROM supplier_purchases p LEFT JOIN unit_conversions c ON c.branch_id = p.branch_id AND c.item_code = p.item_code
          WHERE p.branch_id = $1),
        med AS (SELECT item_code, percentile_cont(0.5) WITHIN GROUP (ORDER BY price) AS median, COUNT(*) AS n FROM base WHERE price > 0 GROUP BY item_code HAVING COUNT(*) >= $4)
        SELECT to_char(b.purchase_date, 'YYYY-MM-DD') AS date, b.ref_no, b.supplier_name, b.item_code, b.item_name, b.qty_small, b.unit_small, b.qty_large, b.unit, b.amount, b.price, m.median
        FROM base b JOIN med m ON m.item_code = b.item_code
        WHERE b.price > 0 AND (b.price >= m.median * $5 OR b.price <= m.median / $5) AND b.purchase_date BETWEEN $2 AND $3
        ORDER BY b.purchase_date DESC, b.ref_no LIMIT 5000`, [req.params.branchId, from, to, MIN_HISTORY, PRICE_FACTOR])).rows;
      res.json({ success: true, data: { factor: PRICE_FACTOR, rows: rows.map((r) => ({ date: r.date, refNo: r.ref_no || '', supplier: r.supplier_name || '', code: r.item_code, name: r.item_name, qty: Number(r.qty_small), unitSmall: r.unit_small || '', unit: r.unit || '', amount: Number(r.amount), price: Number(r.price), median: Number(r.median) })) } });
    } catch (e) {
      console.error('Price alerts error:', e);
      res.status(500).json({ success: false, message: e.message });
    }
  });
}

module.exports = { register, isSuspect };
