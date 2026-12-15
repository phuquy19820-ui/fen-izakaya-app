// CRM nhà hàng: nhận diện khách từ hóa đơn POS (CUKCUK), hạng thẻ thành viên, phân khúc RFM, điểm tích lũy.
const crypto = require('crypto');
const { customerGroup, GROUPS } = require('./revenueService');
const { normalizeString } = require('./bomService');

const GROUP_LABEL = Object.fromEntries(GROUPS.map((g) => [g.key, g.label]));
const KNOWN_TOKENS = new Set(['FB', 'FACEBOOK', 'IG', 'INSTAGRAM', 'TT', 'TIKTOK', 'ZL', 'ZALO', 'HL', 'HOTLINE', 'CTV', 'MKT', 'GG', 'GOOGLE', 'KOL', 'KOC', 'SOCIAL', 'MXH', 'WG']);

const PARSE_VERSION = 2;

// Mẫu tin gửi thẻ thành viên (biến: {ten} {hang} {the})
const TPL_CARD = [
  'Thẻ thành viên',
  '',
  'Xin chào {ten}, bộ phận CSKH FEN Group xin phép gửi đến quý khách hàng thẻ thành viên FEN IZAKAYA (hạng {hang})',
  'Quyền lợi hạng thẻ, khách hàng vui lòng xem qua link: {the}',
  '',
  'Khi thực hiện thanh toán tại các chi nhánh hệ thống FEN Group, quý khách vui lòng đọc SĐT đã đăng ký, hoặc đưa hình ảnh thẻ member để được áp dụng ưu đãi, và tích luỹ điểm chi tiêu',
  '',
  'Hệ thống các chi nhánh Fen Group',
  '',
  '✅ Fen Izakaya - Quán Nhậu Izakaya Tokyo x Hà Nội - 240 Lý Tự Trọng, P. Bến Thành',
  '',
  '✅ Fen Restaurant - Nhà Hàng Ẩm Thực Việt Fusion Chuyên Tổ Chức Tiệc - 91 Phạm Văn Chiêu - P. An Hội Tây',
  '',
  '✅ Thượng Yến by Fen - Tinh hoa Yến Việt Cùng Phong Vị Ẩm Thực Á Đông - 110 Trần Đình Xu - P. Cầu Ông Lãnh'
].join('\n');
const TPL_BDAY = [
  'Chúc mừng sinh nhật:',
  '',
  'FEN Group trân trọng gửi tới Quý Khách {ten} lời chúc mừng sinh nhật tốt đẹp nhất. Chúc Quý khách không chỉ có một ngày đặc biệt của riêng mình thật trọn vẹn, mà sẽ luôn hạnh phúc và thành công trong cuộc sống!',
  'Nhân dịp này, chúng tôi xin gửi tặng Quý Khách món quà sinh nhật đầy ý nghĩa.',
  'Mã voucher: [DÁN MÃ VOUCHER DO KẾ TOÁN XUẤT]',
  'Voucher có giá trị sử dụng 01 lần trong tháng sinh nhật, áp dụng toàn bộ tại hệ thống các chi nhánh Fen Group',
  '',
  'Hệ thống các chi nhánh Fen Group',
  '',
  '✅ Fen Izakaya - Quán Nhậu Izakaya Tokyo x Hà Nội - 240 Lý Tự Trọng, P. Bến Thành',
  '',
  '✅ Fen Restaurant - Nhà Hàng Ẩm Thực Việt Fusion Chuyên Tổ Chức Tiệc - 91 Phạm Văn Chiêu - P. An Hội Tây',
  '',
  '✅ Thượng Yến by Fen - Tinh hoa Yến Việt Cùng Phong Vị Ẩm Thực Á Đông - 110 Trần Đình Xu - P. Cầu Ông Lãnh'
].join('\n');
const TPL_VERSION = 3; // tăng khi đổi mẫu "Thẻ thành viên" để thay mẫu đã lưu

const DEFAULT_SETTINGS = {
  brand: 'FEN IZAKAYA',
  // Chính sách hạng thành viên FEN (v5): Silver (cơ bản, khi để lại thông tin) -> Gold (Vàng) -> Diamond (Kim cương).
  // Mã hạng (key) giữ nguyên 'diamond' (= Gold) và 'luxury' (= Diamond) để không mất hạng đã gán tay cho khách.
  // Hạng chỉ xét theo TỔNG CHI TIÊU tại quán trong 12 tháng gần nhất (không xét theo điểm tích lũy); khách mới có 1 hóa đơn lớn được xếp hạng ngay.
  policyVersion: 5,
  tierPeriod: 'rolling12',
  cardMonths: 12, // thẻ có hiệu lực 12 tháng kể từ ngày phát sinh
  expiryWarnDays: 30, // báo trước khi hạng sắp hết hạn
  tiers: [
    { key: 'silver', name: 'FEN SILVER MEMBER', min: 0, newBillMin: 0, discountPct: 0, birthdayVoucher: 0, perks: ['Hạng thành viên cơ bản: khách để lại thông tin (họ tên, số điện thoại) là có thẻ', 'Cập nhật chương trình và ưu đãi mới của FEN', 'Chi tiêu tích lũy để nâng lên hạng Gold và Diamond'] },
    { key: 'diamond', name: 'FEN GOLD MEMBER', min: 20000000, newBillMin: 5000000, discountPct: 8, birthdayVoucher: 500000, perks: ['Chiết khấu trực tiếp 8% trên tổng hóa đơn (không áp dụng đồng thời với các CTKM, combo khuyến mãi khác)', 'Sinh nhật tặng voucher 500.000đ + tặng bánh sinh nhật (hiệu lực 30 ngày, tặng 1 lần/năm)', 'Ưu tiên đặt bàn', 'Ưu đãi riêng theo từng tháng'] },
    { key: 'luxury', name: 'FEN DIAMOND MEMBER', min: 40000000, newBillMin: 10000000, discountPct: 15, birthdayVoucher: 1000000, perks: ['Chiết khấu trực tiếp 15% trên tổng hóa đơn (không áp dụng đồng thời với các CTKM, combo khuyến mãi khác)', 'Sinh nhật tặng voucher 1.000.000đ + tặng bánh sinh nhật (hiệu lực 30 ngày, tặng 1 lần/năm)', 'Quà Tết (áp dụng khi Fen sản xuất được thẻ)', 'Giữ bàn ưu tiên', 'Ưu tiên trải nghiệm món mới', 'Ưu tiên khu vực chỗ ngồi đẹp trong các dịp lễ cao điểm'] }
  ],
  // Điều kiện sử dụng ưu đãi (hiển thị trên thẻ thành viên)
  terms: [
    'Đã áp dụng chiết khấu thành viên (8% / 15%) thì không áp dụng đồng thời với các chương trình khuyến mãi, combo khuyến mãi khác.',
    'Voucher sinh nhật chỉ tặng 1 lần/năm, hiệu lực 30 ngày, không ràng buộc điều kiện áp dụng khác.',
    'Hạng thành viên chỉ xét theo tổng chi tiêu tại quán (không xét theo điểm tích lũy): đủ mức thì nâng hạng, không duy trì đủ mức thì hạ hạng.'
  ],
  pointsRate: 10000, // 10.000đ = 1 điểm
  pointsValidYears: 1, // điểm tính theo NĂM THÀNH VIÊN (kể từ ngày đăng ký, lặp lại mỗi năm): điểm phát sinh trong một năm có hiệu lực đến ngày kỷ niệm đăng ký kế tiếp (1 = hết hạn vào kỷ niệm kế tiếp)
  // Mẫu tin nhắn gửi nhanh qua Zalo / SMS / Facebook. Biến: {ten} {hang} {quan} {the}
  messageTemplates: [
    { name: 'Chúc mừng sinh nhật', text: TPL_BDAY },
    { name: 'Cảm ơn sau khi ghé quán', text: 'Cảm ơn {ten} đã ghé {quan}. Rất mong nhận được góp ý của anh/chị để chúng tôi phục vụ tốt hơn. Hẹn gặp lại anh/chị!' },
    { name: 'Mời quay lại', text: 'Xin chào {ten}, lâu rồi {quan} chưa được đón anh/chị. Mời anh/chị ghé quán, chúng tôi có nhiều món mới và ưu đãi dành riêng cho thành viên hạng {hang}.' },
    { name: 'Thẻ thành viên', text: TPL_CARD }
  ],
  newDays: 30,
  winbackDays: 60,
  lostDays: 120
};

const pad = (n) => String(n).padStart(2, '0');
const todayVn = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

// ---- chất lượng số điện thoại: số "giữ chỗ" trên POS (0999999999, 01234567890...) không phải khách thật
function isDummyPhone(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  return /(\d)\1{5,}/.test(d) || /(?:0123456|1234567|2345678|3456789|9876543|8765432|7654321|6543210)/.test(d);
}
// '' = hợp lệ; 'format' = sai định dạng số Việt Nam (di động 10 số, bàn 11 số) nên có thể gõ nhầm
function phoneIssue(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (/^0(3|5|7|8|9)\d{8}$/.test(d) || /^02\d{9}$/.test(d) || /^1[89]00\d{4,6}$/.test(d)) return '';
  return 'format';
}

// ---- nhận diện khách từ tên khách hàng trên POS
function parseCustomerName(raw) {
  const original = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
  if (!original || /^null$/i.test(original)) return null;
  // số điện thoại Việt Nam trong tên (vd. "Mr.Huy (HOTLINE) - 0888927388")
  let phone = '';
  const re = /(\+?84|0)(?:[\s.\-]?\d){8,10}/g;
  let m;
  let phoneText = '';
  while ((m = re.exec(original))) {
    let d = m[0].replace(/\D/g, '');
    if (d.startsWith('84') && d.length >= 11) d = '0' + d.slice(2);
    if (/^0\d{9,10}$/.test(d)) { phoneText = m[0]; if (!isDummyPhone(d)) phone = d; }
  }
  const group = customerGroup(original);
  // phần trong ngoặc: nền tảng/nguồn hoặc tên người giới thiệu (vd. "( AN )", "( A.LỘC )")
  const parens = [];
  let rest = original.replace(/[\(\（]([^\)\）]*)[\)\）]?/g, (_, inner) => { parens.push(inner.trim()); return ' '; });
  if (phoneText) rest = rest.replace(phoneText, ' ');
  let display = rest.replace(/\s*[-–]\s*\d{5,}\s*$/, '').replace(/^[\s\-–]+|[\s\-–]+$/g, '').replace(/\s+/g, ' ').trim() || original;
  // tiền tố là ký hiệu nguồn ("FB - MS LINH", "CTV - MS SOU"): bỏ tiền tố, giữ tên khách
  const pre = display.match(/^([A-Za-z.]{2,10})\s*-\s+(.{2,})$/);
  if (pre && KNOWN_TOKENS.has(pre[1].toUpperCase().replace(/[^A-Z]/g, ''))) display = pre[2].trim();
  const refBy = parens.filter((p) => p && !KNOWN_TOKENS.has(p.toUpperCase().replace(/[^A-Z]/g, ''))).join(', ').substring(0, 120);
  const key = phone ? 'p:' + phone : 'n:' + normalizeString(display);
  if (key === 'n:' || key.length < 5) return null;
  return { key, name: display.substring(0, 120), phone, group, walkin: group === 'WG', refBy, source: group === 'OTHER' ? '' : (GROUP_LABEL[group] || group) };
}

const newToken = () => crypto.randomBytes(12).toString('base64url');

async function init(pool) {
  const q = (s) => pool.query(s);
  await q('ALTER TABLE cukcuk_invoices ADD COLUMN IF NOT EXISTS cust_key VARCHAR(80)');
  await q('ALTER TABLE cukcuk_invoices ADD COLUMN IF NOT EXISTS cust_phone VARCHAR(20)');
  await q('ALTER TABLE cukcuk_invoices ADD COLUMN IF NOT EXISTS cust_display VARCHAR(160)');
  await q('ALTER TABLE cukcuk_invoices ADD COLUMN IF NOT EXISTS cust_group VARCHAR(20)');
  await q('CREATE INDEX IF NOT EXISTS idx_cukcuk_invoices_cust ON cukcuk_invoices (cust_key)');
  await q(`CREATE TABLE IF NOT EXISTS crm_settings (key VARCHAR(60) PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMP DEFAULT NOW())`);
  await q(`CREATE TABLE IF NOT EXISTS crm_customers (
    id SERIAL PRIMARY KEY, member_no SERIAL, cust_key VARCHAR(80) UNIQUE, name VARCHAR(160) NOT NULL, phone VARCHAR(20), email VARCHAR(160),
    gender VARCHAR(10), birthday DATE, address VARCHAR(300), company VARCHAR(160), source VARCHAR(80), ref_by VARCHAR(160),
    notes TEXT, preferences TEXT, allergies TEXT, tags TEXT[] DEFAULT '{}', status VARCHAR(20) DEFAULT 'active', owner_id INT,
    branch_id VARCHAR(50), tier_override VARCHAR(20), card_token VARCHAR(40) UNIQUE, is_manual BOOLEAN DEFAULT FALSE,
    created_by INT, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW()
  )`);
  await q('CREATE INDEX IF NOT EXISTS idx_crm_customers_phone ON crm_customers (phone)');
  await q('ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS social_link VARCHAR(300)');
  await q('ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS consent VARCHAR(10)');
  await q('ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS consent_at TIMESTAMP');
  await q('ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS consent_by VARCHAR(120)');
  await q(`CREATE TABLE IF NOT EXISTS crm_interactions (
    id SERIAL PRIMARY KEY, customer_id INT NOT NULL, type VARCHAR(20) NOT NULL DEFAULT 'note', content TEXT, rating INT, outcome VARCHAR(120),
    user_id INT, user_name VARCHAR(120), follow_up_date DATE, created_at TIMESTAMP DEFAULT NOW()
  )`);
  await q('CREATE INDEX IF NOT EXISTS idx_crm_interactions_cust ON crm_interactions (customer_id)');
  await q(`CREATE TABLE IF NOT EXISTS crm_tasks (
    id SERIAL PRIMARY KEY, customer_id INT, deal_id INT, title VARCHAR(200) NOT NULL, description TEXT, due_date DATE, priority VARCHAR(10) DEFAULT 'normal',
    status VARCHAR(10) DEFAULT 'open', assignee_id INT, branch_id VARCHAR(50), auto_key VARCHAR(80) UNIQUE, created_by INT,
    created_at TIMESTAMP DEFAULT NOW(), done_at TIMESTAMP
  )`);
  await q(`CREATE TABLE IF NOT EXISTS crm_deals (
    id SERIAL PRIMARY KEY, customer_id INT, contact_name VARCHAR(160), contact_phone VARCHAR(30), title VARCHAR(200) NOT NULL, deal_type VARCHAR(30) DEFAULT 'Đặt tiệc',
    branch_id VARCHAR(50), event_date DATE, guests INT, expected_value NUMERIC(18,0) DEFAULT 0, deposit NUMERIC(18,0) DEFAULT 0, stage VARCHAR(20) DEFAULT 'new',
    lost_reason VARCHAR(200), owner_id INT, notes TEXT, created_by INT, created_at TIMESTAMP DEFAULT NOW(), updated_at TIMESTAMP DEFAULT NOW(), closed_at TIMESTAMP
  )`);
  await q(`CREATE TABLE IF NOT EXISTS crm_points_ledger (
    id SERIAL PRIMARY KEY, customer_id INT NOT NULL, points INT NOT NULL, reason VARCHAR(200), user_id INT, user_name VARCHAR(120), created_at TIMESTAMP DEFAULT NOW()
  )`);
  await reparseIfNeeded(pool);
}

// Đổi cách nhận diện tên khách: nhận diện lại toàn bộ (chỉ khi chưa có dữ liệu do người dùng nhập, tránh mất ghi chú)
async function reparseIfNeeded(pool) {
  const v = (await pool.query("SELECT value FROM crm_settings WHERE key = 'parse'")).rows[0];
  if (v && Number(v.value.version) >= PARSE_VERSION) return;
  const used = (await pool.query(`SELECT (SELECT COUNT(*) FROM crm_interactions) + (SELECT COUNT(*) FROM crm_tasks) + (SELECT COUNT(*) FROM crm_points_ledger)
    + (SELECT COUNT(*) FROM crm_deals WHERE customer_id IS NOT NULL)
    + (SELECT COUNT(*) FROM crm_customers WHERE is_manual OR tier_override IS NOT NULL OR COALESCE(notes, '') <> '' OR birthday IS NOT NULL OR COALESCE(email, '') <> '' OR cardinality(tags) > 0) AS n`)).rows[0].n;
  if (Number(used) === 0) {
    await pool.query('UPDATE cukcuk_invoices SET cust_key = NULL');
    await pool.query('DELETE FROM crm_customers WHERE NOT is_manual');
  }
  await pool.query("INSERT INTO crm_settings (key, value) VALUES ('parse', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify({ version: PARSE_VERSION })]);
}

// ---- cài đặt
async function getSettings(pool) {
  const r = await pool.query("SELECT value FROM crm_settings WHERE key = 'main'");
  const v = r.rows[0] ? r.rows[0].value : {};
  const fresh = v.policyVersion === DEFAULT_SETTINGS.policyVersion; // cài đặt cũ (chính sách cũ) được thay bằng chính sách mới
  const s = { ...DEFAULT_SETTINGS, ...v };
  if (!fresh) s.tierPeriod = DEFAULT_SETTINGS.tierPeriod;
  s.tiers = (fresh && Array.isArray(v.tiers) && v.tiers.length ? v.tiers : DEFAULT_SETTINGS.tiers)
    .map((t) => ({ key: String(t.key), name: String(t.name || t.key), min: Number(t.min) || 0, newBillMin: Number(t.newBillMin) || 0, discountPct: Number(t.discountPct) || 0, birthdayVoucher: Number(t.birthdayVoucher) || 0, perks: Array.isArray(t.perks) ? t.perks.map(String) : [] }))
    .sort((a, b) => a.min - b.min);
  if (s.tiers[0]) s.tiers[0].min = 0;
  s.terms = (fresh && Array.isArray(v.terms) ? v.terms : DEFAULT_SETTINGS.terms).map((t) => String(t || '').trim().substring(0, 300)).filter(Boolean).slice(0, 10);
  s.messageTemplates = (Array.isArray(v.messageTemplates) ? v.messageTemplates : DEFAULT_SETTINGS.messageTemplates)
    .map((t) => ({ name: String(t.name || '').trim().substring(0, 60), text: String(t.text || '').trim().substring(0, 2000) })).filter((t) => t.name && t.text).slice(0, 12);
  if (Number(v.tplVersion || 0) < TPL_VERSION) { // thay mẫu "Thẻ thành viên" và "Chúc mừng sinh nhật" đã lưu bằng nội dung mới
    for (const [name, text] of [['Chúc mừng sinh nhật', TPL_BDAY], ['Thẻ thành viên', TPL_CARD]]) {
      const k = s.messageTemplates.findIndex((t) => t.name === name);
      if (k >= 0) s.messageTemplates[k] = { name, text }; else s.messageTemplates.push({ name, text });
    }
  }
  return s;
}
async function saveSettings(pool, body) {
  const cur = await getSettings(pool);
  const next = { ...cur };
  if (Array.isArray(body.tiers) && body.tiers.length >= 2) {
    next.tiers = body.tiers.map((t, i) => ({
      key: String(t.key || 'tier' + i).replace(/[^a-z0-9_]/gi, '').toLowerCase() || 'tier' + i, name: String(t.name || '').trim().substring(0, 40) || 'Hạng ' + (i + 1),
      min: Math.max(0, Number(t.min) || 0), newBillMin: Math.max(0, Number(t.newBillMin) || 0), discountPct: Math.min(100, Math.max(0, Number(t.discountPct) || 0)), birthdayVoucher: Math.max(0, Number(t.birthdayVoucher) || 0), perks: Array.isArray(t.perks) ? t.perks.map((p) => String(p).trim()).filter(Boolean).slice(0, 8) : []
    })).sort((a, b) => a.min - b.min);
    next.tiers[0].min = 0;
  }
  if (['best_month12', 'rolling12', 'lifetime'].includes(body.tierPeriod)) next.tierPeriod = body.tierPeriod;
  for (const k of ['pointsRate', 'newDays', 'winbackDays', 'lostDays']) if (Number(body[k]) > 0) next[k] = Number(body[k]);
  if (Number(body.pointsValidYears) >= 1) next.pointsValidYears = Math.min(3, Math.floor(Number(body.pointsValidYears)));
  next.policyVersion = DEFAULT_SETTINGS.policyVersion;
  for (const k of ['cardMonths', 'expiryWarnDays']) if (Number(body[k]) > 0) next[k] = Number(body[k]);
  if (Array.isArray(body.terms)) next.terms = body.terms;
  if (Array.isArray(body.messageTemplates)) next.messageTemplates = body.messageTemplates;
  next.tplVersion = TPL_VERSION;
  if (body.brand) next.brand = String(body.brand).substring(0, 40);
  await pool.query(`INSERT INTO crm_settings (key, value) VALUES ('main', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [JSON.stringify(next)]);
  cache.at = 0;
  return getSettings(pool);
}

// ---- đồng bộ danh sách khách từ hóa đơn
let lastSync = 0;
async function syncCustomers(pool, force = false) {
  if (!force && Date.now() - lastSync < 20000) return;
  lastSync = Date.now();
  const names = (await pool.query("SELECT DISTINCT customer_name FROM cukcuk_invoices WHERE cust_key IS NULL")).rows;
  for (const r of names) {
    const p = parseCustomerName(r.customer_name);
    // '' = không phải khách (vãng lai / không tên) để khỏi xử lý lại
    await pool.query('UPDATE cukcuk_invoices SET cust_key = $2, cust_phone = $3, cust_display = $4, cust_group = $5 WHERE customer_name IS NOT DISTINCT FROM $1 AND cust_key IS NULL',
      [r.customer_name, p && !p.walkin ? p.key : '', p ? p.phone : '', p ? p.name : '', p ? p.group : '']);
  }
  const fresh = (await pool.query(`
    SELECT i.cust_key, i.cust_phone, (array_agg(i.cust_display ORDER BY i.inv_date DESC))[1] AS name, (array_agg(i.customer_name ORDER BY i.inv_date DESC))[1] AS raw
    FROM cukcuk_invoices i
    WHERE i.cust_key <> '' AND NOT EXISTS (SELECT 1 FROM crm_customers c WHERE c.cust_key = i.cust_key)
    GROUP BY i.cust_key, i.cust_phone`)).rows;
  for (const f of fresh) {
    const p = parseCustomerName(f.raw) || {};
    await pool.query(`INSERT INTO crm_customers (cust_key, name, phone, source, ref_by, card_token) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (cust_key) DO NOTHING`,
      [f.cust_key, f.name || p.name || 'Khách', f.cust_phone || null, p.source || null, p.refBy || null, newToken()]);
  }
  if (names.length || fresh.length) cache.at = 0;
}

// ---- thống kê từng khách + hạng + phân khúc
const cache = { at: 0, data: null };
const REV = '(amount - discount + service_fee - tax_reduction)';

function tierFor(settings, metric, override) {
  if (override) { const t = settings.tiers.find((x) => x.key === override); if (t) return t; }
  let cur = settings.tiers[0];
  for (const t of settings.tiers) if (metric >= t.min) cur = t;
  return cur;
}
function segmentFor(c, settings, today) {
  if (!c.visits) return 'none';
  const rec = daysBetween(c.lastVisit, today);
  if (c.visits <= 1) {
    if (daysBetween(c.firstVisit, today) <= settings.newDays) return 'new'; // mới ghé lần đầu, còn trong thời gian chăm sóc khách mới
    return rec > settings.lostDays ? 'lost' : 'one_time'; // đã quá hạn mà chưa quay lại lần 2
  }
  if (rec > settings.lostDays) return 'lost';
  if (rec > settings.winbackDays) return 'at_risk';
  if (c.visits >= 4) return 'loyal';
  return 'regular';
}
// ---- RFM (Recency - Frequency - Monetary): chấm 1-5 điểm mỗi tiêu chí rồi xếp nhóm theo lưới chuẩn
const RFM_SEGMENTS = {
  champions: 'Khách VIP (Champions)', loyal: 'Trung thành', potential: 'Tiềm năng trung thành', new: 'Khách mới', need_attention: 'Cần chú ý',
  cant_lose: 'Không thể mất', at_risk: 'Có nguy cơ rời bỏ', sleepy: 'Sắp ngủ đông', lost: 'Đã mất'
};
const rScore = (days) => (days <= 30 ? 5 : days <= 60 ? 4 : days <= 90 ? 3 : days <= 180 ? 2 : 1);
const fScore = (v12) => (v12 >= 6 ? 5 : v12 >= 4 ? 4 : v12 === 3 ? 3 : v12 === 2 ? 2 : 1);
function rfmSegment(r, f, m) {
  const fm = (f + m) / 2;
  if (f === 1 && r >= 4) return 'new';
  if (r >= 4 && fm >= 4) return 'champions';
  if (r >= 3 && fm >= 3) return 'loyal';
  if (r >= 4) return 'potential';
  if (r === 3) return 'need_attention';
  if (r <= 2 && fm >= 4) return 'cant_lose';
  if (r <= 2 && fm >= 3) return 'at_risk';
  if (r === 2) return 'sleepy';
  return 'lost';
}
// M chấm theo ngũ phân vị chi tiêu 12 tháng của các khách đang xét
function applyRfm(list) {
  const act = list.filter((c) => c.visits > 0 && c.status !== 'inactive');
  const vals = act.map((c) => c.spend12).sort((a, b) => a - b);
  const cut = [0.2, 0.4, 0.6, 0.8].map((q) => (vals.length ? vals[Math.min(vals.length - 1, Math.floor(q * vals.length))] : 0));
  act.forEach((c) => {
    const r = rScore(c.recencyDays == null ? 9999 : c.recencyDays);
    const f = fScore(c.visits12 || 0);
    const m = c.spend12 > 0 ? 1 + cut.filter((x) => c.spend12 > x).length : 1;
    const seg = rfmSegment(r, f, m);
    c.rfm = { r, f, m, code: `${r}${f}${m}`, seg, label: RFM_SEGMENTS[seg] };
  });
}

const SEGMENTS = { new: 'Khách mới', one_time: 'Ghé 1 lần, chưa quay lại', loyal: 'Thân thiết', regular: 'Thường xuyên', at_risk: 'Có nguy cơ rời bỏ', lost: 'Đã mất', none: 'Chưa phát sinh' };

// Điểm theo NĂM THÀNH VIÊN: năm bắt đầu từ ngày đăng ký (ngày đầu tiên ghé quán) và lặp lại mỗi năm. Điểm (tích theo chi tiêu + cộng/trừ tay)
// phát sinh trong một năm thành viên có hiệu lực tới hết năm đó (validYears = 1) hoặc thêm vài năm nữa nếu cài đặt cho phép.
function pointsByMembershipYear(since, today, validYears, rate, spendList, ledgerList) {
  const [sy, sm, sd] = since.split('-').map(Number);
  const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const mk = (y) => `${y}-${pad(sm)}-${pad(sm === 2 && sd === 29 && !leap(y) ? 28 : sd)}`;
  let y0 = Number(today.slice(0, 4));
  if (mk(y0) > today) y0 -= 1; // năm thành viên hiện tại bắt đầu từ ngày kỷ niệm gần nhất đã qua
  const n = Math.max(1, validYears || 1);
  const buckets = [];
  for (let k = 0; k < n; k++) buckets.push({ from: mk(y0 - k), to: k === 0 ? '9999-12-31' : mk(y0 - k + 1), earned: 0, adj: 0 });
  const inB = (b, d) => d >= b.from && d < b.to;
  const bySpend = buckets.map(() => 0);
  (spendList || []).forEach((r) => { buckets.forEach((b, i) => { if (inB(b, r.d)) bySpend[i] += r.amt; }); });
  (ledgerList || []).forEach((r) => { buckets.forEach((b) => { if (inB(b, r.d)) b.adj += r.pts; }); });
  buckets.forEach((b, i) => { b.earned = Math.floor(bySpend[i] / rate); });
  const total = Math.max(0, buckets.reduce((a, b) => a + b.earned + b.adj, 0));
  const oldest = buckets[buckets.length - 1];
  const expiring = Math.max(0, Math.min(total, oldest.earned + oldest.adj));
  return { points: total, expireOn: mk(y0 + 1), expiring, yearStart: buckets[0].from };
}

async function loadAll(pool, force = false) {
  await syncCustomers(pool, force);
  if (!force && cache.data && Date.now() - cache.at < 30000) return cache.data;
  const settings = await getSettings(pool);
  const today = todayVn();
  const custs = (await pool.query(`SELECT c.*, COALESCE((SELECT SUM(points) FROM crm_points_ledger l WHERE l.customer_id = c.id), 0) AS ledger_points,
    (SELECT MAX(created_at) FROM crm_interactions i WHERE i.customer_id = c.id) AS last_contact FROM crm_customers c ORDER BY c.id`)).rows;
  const per = (await pool.query(`
    SELECT cust_key, branch_id, COUNT(*) AS invoices, COUNT(DISTINCT inv_date) AS visits, to_char(MIN(inv_date), 'YYYY-MM-DD') AS first_visit, to_char(MAX(inv_date), 'YYYY-MM-DD') AS last_visit,
           SUM(${REV}) AS spend, SUM(people) AS guests, SUM(${REV}) FILTER (WHERE inv_date >= $1::date - 365) AS spend12
    FROM cukcuk_invoices WHERE cust_key <> '' GROUP BY cust_key, branch_id`, [today])).rows;
  const months = (await pool.query(`
    SELECT cust_key, to_char(inv_date, 'YYYY-MM') AS ym, SUM(${REV}) AS spend FROM cukcuk_invoices
    WHERE cust_key <> '' AND inv_date >= date_trunc('month', $1::date - interval '11 months') GROUP BY cust_key, ym`, [today])).rows;
  // hóa đơn lớn nhất trong ngày đầu tiên khách ghé (xét khách mới) và các hóa đơn 12 tháng gần nhất (tính ngày hết hạn hạng)
  const firstBills = (await pool.query(`
    SELECT i.cust_key, MAX(${REV}) AS first_bill FROM cukcuk_invoices i
    JOIN (SELECT cust_key, MIN(inv_date) AS d FROM cukcuk_invoices WHERE cust_key <> '' GROUP BY cust_key) f ON f.cust_key = i.cust_key AND f.d = i.inv_date
    GROUP BY i.cust_key`)).rows;
  const firstBillOf = new Map(firstBills.map((r) => [r.cust_key, Number(r.first_bill) || 0]));
  const recentRows = (await pool.query(`
    SELECT cust_key, to_char(inv_date, 'YYYY-MM-DD') AS d, SUM(${REV}) AS amt FROM cukcuk_invoices
    WHERE cust_key <> '' AND inv_date >= $1::date - 366 GROUP BY cust_key, inv_date ORDER BY inv_date`, [today])).rows;
  const recentOf = new Map();
  recentRows.forEach((r) => { if (!recentOf.has(r.cust_key)) recentOf.set(r.cust_key, []); recentOf.get(r.cust_key).push({ d: r.d, amt: Number(r.amt) || 0 }); });
  const ptRows = (await pool.query(`SELECT cust_key, to_char(inv_date, 'YYYY-MM-DD') AS d, SUM(${REV}) AS amt FROM cukcuk_invoices
    WHERE cust_key <> '' AND inv_date >= $1::date - 1100 GROUP BY cust_key, inv_date`, [today])).rows;
  const spendDays = new Map();
  ptRows.forEach((r) => { if (!spendDays.has(r.cust_key)) spendDays.set(r.cust_key, []); spendDays.get(r.cust_key).push({ d: r.d, amt: Number(r.amt) || 0 }); });
  const ledRows = (await pool.query(`SELECT customer_id, points, to_char(created_at + interval '7 hours', 'YYYY-MM-DD') AS d FROM crm_points_ledger WHERE created_at >= NOW() - interval '1110 days'`)).rows;
  const ledgerDays = new Map();
  ledRows.forEach((r) => { if (!ledgerDays.has(r.customer_id)) ledgerDays.set(r.customer_id, []); ledgerDays.get(r.customer_id).push({ d: r.d, pts: Number(r.points) || 0 }); });
  const addDaysStr = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const cardDays = Math.round((settings.cardMonths || 12) * 30.4375);
  const levelBySpend = (amt) => { let l = 0; settings.tiers.forEach((t, k) => { if (k > 0 && amt >= t.min) l = k; }); return l; };
  const byKey = new Map();
  per.forEach((r) => { if (!byKey.has(r.cust_key)) byKey.set(r.cust_key, { branches: {}, months: {} }); byKey.get(r.cust_key).branches[r.branch_id] = { invoices: Number(r.invoices), visits: Number(r.visits), firstVisit: r.first_visit, lastVisit: r.last_visit, spend: Number(r.spend) || 0, guests: Number(r.guests) || 0, spend12: Number(r.spend12) || 0 }; });
  months.forEach((r) => { if (byKey.has(r.cust_key)) byKey.get(r.cust_key).months[r.ym] = Number(r.spend) || 0; });

  // chỉ khách có số điện thoại mới là thành viên; khách không có số điện thoại bị loại hoàn toàn khỏi CRM
  const hasPhone = (c) => String(c.phone || '').replace(/\D/g, '').length >= 8 && !isDummyPhone(c.phone);
  const list = custs.filter(hasPhone).map((c) => {
    const st = byKey.get(c.cust_key) || { branches: {}, months: {} };
    const bs = Object.values(st.branches);
    const spend = bs.reduce((a, b) => a + b.spend, 0);
    const spend12 = bs.reduce((a, b) => a + b.spend12, 0);
    const visits = bs.reduce((a, b) => a + b.visits, 0);
    const firstVisit = bs.map((b) => b.firstVisit).sort()[0] || '';
    const lastVisit = bs.map((b) => b.lastVisit).sort().pop() || '';
    const bestMonth = Math.max(0, ...Object.values(st.months));
    const metric = spend12; // chi tiêu tích lũy 12 tháng gần nhất
    const tiers = settings.tiers;
    const inv12 = recentOf.get(c.cust_key) || [];
    const fb = firstBillOf.get(c.cust_key) || 0;
    const spendLevel = levelBySpend(spend12);
    // khách mới lần đầu: hóa đơn lần đầu vượt ngưỡng thì được xếp hạng ngay, hiệu lực 12 tháng kể từ ngày đó
    let newLevel = 0;
    if (firstVisit && daysBetween(firstVisit, today) <= cardDays) tiers.forEach((t, k) => { if (k > 0 && t.newBillMin > 0 && fb >= t.newBillMin) newLevel = k; });
    const ovIdx = c.tier_override ? tiers.findIndex((t) => t.key === c.tier_override) : -1;
    const level = Math.max(spendLevel, newLevel, ovIdx);
    const tier = tiers[level];
    const source = level === 0 ? 'none' : ovIdx === level ? 'manual' : spendLevel === level ? 'spend' : 'newbill';
    let validUntil = '';
    let afterLevel = null;
    if (level > 0 && ovIdx < level) {
      const cands = [];
      if (newLevel >= level) cands.push(addDaysStr(firstVisit, cardDays));
      if (spendLevel >= level) {
        let total = spend12;
        let lapse = '';
        for (const r of inv12) { if (r.d < addDaysStr(today, -365)) continue; total -= r.amt; if (levelBySpend(total) < level) { lapse = addDaysStr(r.d, 366); break; } }
        if (lapse) cands.push(lapse);
      }
      if (cands.length) {
        validUntil = cands.sort().pop();
        const from = addDaysStr(validUntil, -365);
        afterLevel = levelBySpend(inv12.filter((r) => r.d >= from).reduce((a, r) => a + r.amt, 0));
        if (afterLevel >= level) afterLevel = Math.max(0, level - 1);
      }
    }
    const expiresInDays = validUntil ? daysBetween(today, validUntil) : null;
    const next = tiers[level + 1] || null;
    const sinceDate = firstVisit || String(c.created_at ? new Date(new Date(c.created_at).getTime() + 7 * 3600 * 1000).toISOString() : today).slice(0, 10);
    const pt = pointsByMembershipYear(sinceDate, today, settings.pointsValidYears, settings.pointsRate, spendDays.get(c.cust_key), ledgerDays.get(c.id));
    // mã trên thẻ = FEN-<số điện thoại> để nhân viên nhập đúng khách khi thanh toán; chưa có SĐT thì dùng số thứ tự
    const obj = {
      id: c.id, memberNo: c.member_no, memberCode: 'FEN-' + (String(c.phone || '').replace(/\D/g, '') || String(c.member_no).padStart(6, '0')), key: c.cust_key, name: c.name, phone: c.phone || '', phoneIssue: phoneIssue(c.phone), email: c.email || '', gender: c.gender || '',
      birthday: c.birthday ? new Date(new Date(c.birthday).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10) : '', address: c.address || '', company: c.company || '',
      source: c.source || '', socialLink: c.social_link || '', refBy: c.ref_by || '', notes: c.notes || '', preferences: c.preferences || '', allergies: c.allergies || '', tags: c.tags || [], status: c.status,
      ownerId: c.owner_id, branchId: c.branch_id, isManual: c.is_manual, tierOverride: c.tier_override || '', cardToken: c.card_token, createdAt: c.created_at,
      lastContact: c.last_contact, byBranch: st.branches, branches: Object.keys(st.branches),
      spend, spend12, bestMonth, visits, invoices: bs.reduce((a, b) => a + b.invoices, 0), guests: bs.reduce((a, b) => a + b.guests, 0), firstVisit, lastVisit,
      avgBill: bs.reduce((a, b) => a + b.invoices, 0) ? spend / bs.reduce((a, b) => a + b.invoices, 0) : 0,
      tier: tier.key, tierName: tier.name, tierMetric: metric, tierSource: source, validUntil, expiresInDays, expiringSoon: !!validUntil && expiresInDays <= (settings.expiryWarnDays || 30), afterTierName: afterLevel === null ? '' : tiers[afterLevel].name, firstBill: fb, discountPct: tier.discountPct || 0,
      nextTier: next ? { key: next.key, name: next.name, min: next.min, need: Math.max(0, next.min - metric), newBillMin: next.newBillMin || 0 } : null,
      points: pt.points, pointsExpireOn: pt.expireOn, pointsExpiring: pt.expiring, pointsYearStart: pt.yearStart, pointsLifetime: Math.max(0, Math.floor(spend / settings.pointsRate) + Number(c.ledger_points || 0)),
      recencyDays: lastVisit ? daysBetween(lastVisit, today) : null,
      visits12: inv12.filter((r) => r.d >= addDaysStr(today, -365)).length,
      consent: c.consent || '', consentAt: c.consent_at || null, consentBy: c.consent_by || ''
    };
    obj.segment = segmentFor(obj, settings, today);
    return obj;
  });
  applyRfm(list);
  cache.data = { settings, list, today };
  cache.at = Date.now();
  return cache.data;
}
const invalidate = () => { cache.at = 0; };

// lọc theo chi nhánh được phép: khách POS phải có phát sinh ở chi nhánh được gán; khách nhập tay theo chi nhánh của khách (trống = mọi người thấy)
function scopeFor(user, allBranchIds) {
  if (user.role === 'admin') return null;
  return new Set((user.branchIds || []).filter((b) => allBranchIds.includes(b)));
}
function visibleTo(c, scope) {
  if (!scope) return true;
  if (c.isManual && !c.branches.length) return !c.branchId || scope.has(c.branchId);
  return c.branches.some((b) => scope.has(b)) || (c.isManual && c.branchId && scope.has(c.branchId));
}
// che số liệu của chi nhánh ngoài phạm vi
function maskFor(c, scope, settings, today) {
  if (!scope) return c;
  const byBranch = Object.fromEntries(Object.entries(c.byBranch).filter(([b]) => scope.has(b)));
  const bs = Object.values(byBranch);
  const spend = bs.reduce((a, b) => a + b.spend, 0);
  const out = { ...c, byBranch, branches: Object.keys(byBranch), spend, visits: bs.reduce((a, b) => a + b.visits, 0), invoices: bs.reduce((a, b) => a + b.invoices, 0),
    guests: bs.reduce((a, b) => a + b.guests, 0), spend12: bs.reduce((a, b) => a + b.spend12, 0), avgBill: bs.reduce((a, b) => a + b.invoices, 0) ? spend / bs.reduce((a, b) => a + b.invoices, 0) : 0,
    firstVisit: bs.map((b) => b.firstVisit).sort()[0] || '', lastVisit: bs.map((b) => b.lastVisit).sort().pop() || '' };
  if (settings && today) {
    out.recencyDays = out.lastVisit ? daysBetween(out.lastVisit, today) : null;
    out.segment = segmentFor(out, settings, today);
  }
  return out;
}

module.exports = { RFM_SEGMENTS, isDummyPhone, phoneIssue, init, getSettings, saveSettings, loadAll, invalidate, syncCustomers, parseCustomerName, scopeFor, visibleTo, maskFor, newToken, DEFAULT_SETTINGS, SEGMENTS, todayVn, daysBetween, REV };
