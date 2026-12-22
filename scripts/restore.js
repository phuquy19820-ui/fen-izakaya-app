// Khôi phục dữ liệu từ file backup vào MỘT CƠ SỞ DỮ LIỆU MỚI (đã chạy app một lần để tạo bảng).
// Chạy: đặt biến RESTORE_DATABASE_URL rồi: node scripts/restore.js "...\2026-12-22\du-lieu-day-du.jsonl.gz"
// Dòng đã có (trùng khóa) được giữ nguyên, không ghi đè, không xóa gì.
const fs = require('fs');
const zlib = require('zlib');
const readline = require('readline');
const { Client } = require('pg');

const file = process.argv[2];
const url = process.env.RESTORE_DATABASE_URL;
if (!file || !url) { console.error('Cần đường dẫn file backup và biến RESTORE_DATABASE_URL'); process.exit(1); }
const q = (name) => `"${name.replace(/"/g, '""')}"`;

(async () => {
  const data = new Map();
  for await (const line of readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity })) {
    const i = line.indexOf('\t');
    if (i < 0) continue;
    const table = line.slice(0, i);
    if (!data.has(table)) data.set(table, []);
    data.get(table).push(line.slice(i + 1));
  }
  const db = new Client({ connectionString: url });
  await db.connect();
  let pending = [...data.keys()];
  // bảng phụ thuộc bảng khác (khóa ngoại) sẽ được thử lại ở vòng sau
  while (pending.length) {
    const failed = [];
    for (const table of pending) {
      const rows = data.get(table);
      try {
        await db.query('BEGIN');
        for (let i = 0; i < rows.length; i += 2000) {
          await db.query(`INSERT INTO public.${q(table)} SELECT * FROM json_populate_recordset(NULL::public.${q(table)}, $1::json) ON CONFLICT DO NOTHING`, [`[${rows.slice(i, i + 2000).join(',')}]`]);
        }
        await db.query('COMMIT');
        console.log(`OK ${table}: ${rows.length} dòng`);
      } catch (e) {
        await db.query('ROLLBACK');
        failed.push(table);
        data.get(table).error = e.message;
      }
    }
    if (failed.length === pending.length) { failed.forEach((t) => console.error(`LỖI ${t}: ${data.get(t).error}`)); process.exitCode = 1; break; }
    pending = failed;
  }
  // đặt lại bộ đếm id tự tăng
  const seqs = (await db.query("SELECT table_name, column_name, pg_get_serial_sequence(quote_ident(table_name), column_name) AS s FROM information_schema.columns WHERE table_schema = 'public' AND column_default LIKE 'nextval%'")).rows;
  for (const x of seqs) await db.query(`SELECT setval($1, GREATEST((SELECT COALESCE(MAX(${q(x.column_name)}), 0) FROM public.${q(x.table_name)}), 1))`, [x.s]);
  await db.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
