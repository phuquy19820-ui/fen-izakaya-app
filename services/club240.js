// THE 240 MEMBER CLUB (FEN Izakaya): 240 thẻ đánh số 001/240..240/240, hiệu lực 240 ngày từ ngày phát hành,
// mỗi ngày dùng tối đa 1 lần / 1 hóa đơn, được mua 1 món Signature / Cá Đuối giá 1.000đ.
const crm = require('./crmService');

const BRANCH = 'CN_HANOI';
const TOTAL = 240;
const VALID_DAYS = 240;
const START = '2027-01-01';
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const str = (v, n) => String(v == null ? '' : v).trim().substring(0, n);
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const code = (n) => `${String(n).padStart(3, '0')}/${TOTAL}`;
const isManager = (u) => u.role === 'admin' || u.role === 'manager';

function register(app, pool) {
  (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS crm_club_cards (
      id SERIAL PRIMARY KEY, card_no INT NOT NULL UNIQUE, customer_id INT NOT NULL, issued_date DATE NOT NULL, status VARCHAR(10) NOT NULL DEFAULT 'active',
      sale_ref VARCHAR(60), note VARCHAR(500), issued_by VARCHAR(120), created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS crm_club_uses (
      id SERIAL PRIMARY KEY, card_id INT NOT NULL REFERENCES crm_club_cards(id), use_date DATE NOT NULL, ref_no VARCHAR(60) NOT NULL, dish VARCHAR(200),
      user_name VARCHAR(120), created_at TIMESTAMP DEFAULT NOW(), voided_at TIMESTAMP, voided_by VARCHAR(120), void_reason VARCHAR(300)
    )`);
    await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS crm_club_one_per_day ON crm_club_uses (card_id, use_date) WHERE voided_at IS NULL');
  })().catch((e) => console.error('Club240 init error:', e.message));

  // chỉ người được xem chi nhánh của chương trình
  const wrap = (fn) => async (req, res) => {
    try {
      const all = (await pool.query('SELECT branch_id FROM branches')).rows.map((r) => r.branch_id);
      const scope = crm.scopeFor(req.user, all);
      if (scope && !scope.has(BRANCH)) return res.status(403).json({ success: false, message: 'Tài khoản không được phân quyền chi nhánh áp dụng thẻ 240' });
      await fn(req, res);
    } catch (e) { console.error('Club240 error:', e); res.status(500).json({ success: false, message: e.message }); }
  };
  const bad = (res, message, status = 400) => res.status(status).json({ success: false, message });
  const who = (req) => req.user.fullName || req.user.username || '';

  const cardRows = async (where = '', params = []) => (await pool.query(`SELECT c.id, c.card_no, c.customer_id, to_char(c.issued_date, 'YYYY-MM-DD') AS issued, c.status, c.sale_ref, c.note, c.issued_by,
      m.name, m.phone, (SELECT COUNT(*) FROM crm_club_uses u WHERE u.card_id = c.id AND u.voided_at IS NULL) AS uses,
      (SELECT to_char(MAX(u.use_date), 'YYYY-MM-DD') FROM crm_club_uses u WHERE u.card_id = c.id AND u.voided_at IS NULL) AS last_use
    FROM crm_club_cards c LEFT JOIN crm_customers m ON m.id = c.customer_id ${where} ORDER BY c.card_no`, params)).rows.map((r) => {
    const expires = addDays(r.issued, VALID_DAYS);
    return { id: r.id, no: r.card_no, code: code(r.card_no), customerId: r.customer_id, name: r.name || '(đã xóa khách)', phone: r.phone || '', issued: r.issued, expires,
      status: r.status, expired: today() > expires, saleRef: r.sale_ref || '', note: r.note || '', issuedBy: r.issued_by || '', uses: Number(r.uses), lastUse: r.last_use || '' };
  });
  const nextNo = async (db) => {
    const used = new Set((await db.query('SELECT card_no FROM crm_club_cards')).rows.map((r) => r.card_no));
    for (let i = 1; i <= TOTAL; i++) if (!used.has(i)) return i;
    return null;
  };

  app.get('/api/crm/club240', wrap(async (req, res) => {
    const cards = await cardRows();
    const uses = (await pool.query(`SELECT u.id, c.card_no, m.name, to_char(u.use_date, 'YYYY-MM-DD') AS d, u.ref_no, u.dish, u.user_name, u.voided_at IS NOT NULL AS voided, u.void_reason
      FROM crm_club_uses u JOIN crm_club_cards c ON c.id = u.card_id LEFT JOIN crm_customers m ON m.id = c.customer_id ORDER BY u.use_date DESC, u.id DESC LIMIT 1000`)).rows
      .map((r) => ({ id: r.id, code: code(r.card_no), name: r.name || '', date: r.d, refNo: r.ref_no, dish: r.dish || '', by: r.user_name || '', voided: r.voided, reason: r.void_reason || '' }));
    // đối soát: hóa đơn CUKCUK có món giá 1.000đ mà chưa ghi lượt thẻ, và số thẻ đã bán trên POS
    const cheap = (await pool.query(`SELECT i.ref_no, to_char(MAX(i.inv_date), 'YYYY-MM-DD') AS d, string_agg(i.item_name || ' x' || trim_scale(i.qty), ', ') AS dishes, SUM(i.qty) AS qty, MAX(v.customer_name) AS customer
      FROM cukcuk_invoice_items i LEFT JOIN cukcuk_invoices v ON v.branch_id = i.branch_id AND v.ref_no = i.ref_no
      WHERE i.branch_id = $1 AND i.inv_date >= $2 AND i.qty > 0 AND ROUND(i.amount / i.qty) = 1000 GROUP BY i.ref_no ORDER BY MAX(i.inv_date) DESC LIMIT 1000`, [BRANCH, START])).rows;
    const recorded = new Set(uses.filter((u) => !u.voided).map((u) => u.refNo));
    const sold = Number((await pool.query(`SELECT COALESCE(SUM(qty), 0) AS n FROM cukcuk_invoice_items WHERE branch_id = $1 AND inv_date >= $2 AND item_name ILIKE '%member club%'`, [BRANCH, START])).rows[0].n);
    res.json({ success: true, data: { total: TOTAL, start: START, today: today(), nextNo: await nextNo(pool), sold, cards, uses,
      unmatched: cheap.filter((r) => !recorded.has(r.ref_no)).map((r) => ({ refNo: r.ref_no, date: r.d, dishes: r.dishes, qty: Number(r.qty), customer: r.customer || '' })),
      overQty: cheap.filter((r) => Number(r.qty) > 1).map((r) => ({ refNo: r.ref_no, date: r.d, dishes: r.dishes })) } });
  }));

  app.get('/api/crm/club240/customers', wrap(async (req, res) => {
    const q = str(req.query.q, 60);
    if (q.length < 2) return res.json({ success: true, data: [] });
    const r = await pool.query(`SELECT id, name, phone FROM crm_customers WHERE name ILIKE $1 OR ($2 <> '' AND phone LIKE $3) ORDER BY name LIMIT 20`, [`%${q}%`, q.replace(/\D/g, ''), `%${q.replace(/\D/g, '')}%`]);
    res.json({ success: true, data: r.rows });
  }));

  // Phát hành: số thẻ do máy cấp theo thứ tự, mỗi khách một thẻ
  app.post('/api/crm/club240/cards', wrap(async (req, res) => {
    const b = req.body || {};
    const customerId = Number(b.customerId) || 0;
    const issued = isDate(b.issued) ? b.issued : today();
    if (issued < START) return bad(res, 'Chương trình áp dụng từ 01/01/2027');
    if (issued > today() && issued > START) return bad(res, 'Ngày phát hành không được ở tương lai');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('club240'))");
      const cus = (await client.query('SELECT id, name, phone FROM crm_customers WHERE id = $1', [customerId])).rows[0];
      let error = '';
      if (!cus) error = 'Chọn khách hàng';
      else if (!cus.phone) error = 'Khách chưa có số điện thoại — bổ sung trong hồ sơ để xác thực chính chủ';
      else {
        const has = (await client.query("SELECT card_no FROM crm_club_cards WHERE customer_id = $1 AND status <> 'revoked'", [customerId])).rows[0];
        if (has) error = `Khách này đã có thẻ ${code(has.card_no)}`;
      }
      const no = error ? null : await nextNo(client);
      if (!error && !no) error = `Đã phát hành đủ ${TOTAL} thẻ`;
      if (error) { await client.query('ROLLBACK'); return bad(res, error); }
      await client.query('INSERT INTO crm_club_cards (card_no, customer_id, issued_date, sale_ref, note, issued_by) VALUES ($1,$2,$3,$4,$5,$6)', [no, customerId, issued, str(b.saleRef, 60), str(b.note, 500), who(req)]);
      await client.query('COMMIT');
      res.json({ success: true, message: `Đã cấp thẻ ${code(no)} cho ${cus.name} — hạn dùng đến ${addDays(issued, VALID_DAYS).split('-').reverse().join('/')}` });
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
  }));

  app.put('/api/crm/club240/cards/:id', wrap(async (req, res) => {
    if (!isManager(req.user)) return bad(res, 'Chỉ Quản lý/Admin được khóa hoặc thu hồi thẻ', 403);
    const status = ['active', 'locked', 'revoked'].includes(req.body.status) ? req.body.status : null;
    const reason = str(req.body.reason, 300);
    if (!status || (status !== 'active' && !reason)) return bad(res, 'Cần nhập lý do');
    await pool.query("UPDATE crm_club_cards SET status = $2, note = TRIM(BOTH ' ' FROM COALESCE(note, '') || ' ' || $3) WHERE id = $1",
      [Number(req.params.id) || 0, status, reason ? `[${today()} ${who(req)}: ${reason}]` : '']);
    res.json({ success: true, message: 'Đã cập nhật thẻ' });
  }));

  // Xóa thẻ nhập nhầm (chưa dùng lần nào) — số thẻ được cấp lại
  app.delete('/api/crm/club240/cards/:id', wrap(async (req, res) => {
    if (!isManager(req.user)) return bad(res, 'Chỉ Quản lý/Admin được xóa', 403);
    const id = Number(req.params.id) || 0;
    if ((await pool.query('SELECT 1 FROM crm_club_uses WHERE card_id = $1 LIMIT 1', [id])).rows.length) return bad(res, 'Thẻ đã có lượt sử dụng — chỉ có thể khóa hoặc thu hồi');
    await pool.query('DELETE FROM crm_club_cards WHERE id = $1', [id]);
    res.json({ success: true, message: 'Đã xóa thẻ nhập nhầm' });
  }));

  app.post('/api/crm/club240/uses', wrap(async (req, res) => {
    const b = req.body || {};
    const card = (await cardRows('WHERE c.id = $1', [Number(b.cardId) || 0]))[0];
    const date = isDate(b.date) ? b.date : today();
    const refNo = str(b.refNo, 60);
    if (!card) return bad(res, 'Không tìm thấy thẻ');
    if (card.status !== 'active') return bad(res, card.status === 'locked' ? 'Thẻ đang bị khóa' : 'Thẻ đã bị thu hồi');
    if (date < card.issued || date > card.expires) return bad(res, 'Ngày dùng nằm ngoài thời hạn thẻ');
    if (date > today()) return bad(res, 'Ngày dùng không được ở tương lai');
    if (!refNo) return bad(res, 'Nhập số hóa đơn trên CUKCUK');
    if (!b.confirmed) return bad(res, 'Xác nhận đủ điều kiện trước khi ghi lượt dùng');
    if ((await pool.query('SELECT 1 FROM crm_club_uses WHERE ref_no = $1 AND voided_at IS NULL LIMIT 1', [refNo])).rows.length) return bad(res, 'Hóa đơn này đã dùng ưu đãi của một thẻ');
    try {
      await pool.query('INSERT INTO crm_club_uses (card_id, use_date, ref_no, dish, user_name) VALUES ($1,$2,$3,$4,$5)', [card.id, date, refNo, str(b.dish, 200), who(req)]);
    } catch (e) {
      if (e.code === '23505') return bad(res, 'Thẻ đã được dùng trong ngày này');
      throw e;
    }
    res.json({ success: true, message: `Đã ghi lượt dùng thẻ ${card.code} — ${card.name}` });
  }));

  // Hủy lượt dùng (hoàn/hủy hóa đơn, đổi món): giữ lại dấu vết kèm lý do
  app.post('/api/crm/club240/uses/:id/void', wrap(async (req, res) => {
    if (!isManager(req.user)) return bad(res, 'Cần Quản lý/Admin xác nhận', 403);
    const reason = str((req.body || {}).reason, 300);
    if (!reason) return bad(res, 'Cần nhập lý do');
    await pool.query('UPDATE crm_club_uses SET voided_at = NOW(), voided_by = $2, void_reason = $3 WHERE id = $1 AND voided_at IS NULL', [Number(req.params.id) || 0, who(req), reason]);
    res.json({ success: true, message: 'Đã hủy lượt dùng' });
  }));

  app.get('/api/crm/club240/customer/:id', wrap(async (req, res) => {
    res.json({ success: true, data: await cardRows('WHERE c.customer_id = $1', [Number(req.params.id) || 0]) });
  }));
}

module.exports = { register };
