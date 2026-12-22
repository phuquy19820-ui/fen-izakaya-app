// Sao lưu toàn bộ dữ liệu của app (PostgreSQL) ra thư mục trên máy.
// Chạy: node scripts/backup.js ["thư mục đích"]   (kết nối lấy từ DATABASE_URL trong .env)
// Mỗi ngày tạo một thư mục YYYY-MM-DD gồm:
//   du-lieu-day-du.jsonl.gz  : đầy đủ, dùng để khôi phục (scripts/restore.js)
//   excel\<tên bảng>.csv     : mở bằng Excel để tra cứu
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { once } = require('events');
const { finished } = require('stream/promises');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { Client } = require('pg');

const DEST = process.argv[2] || process.env.BACKUP_DIR || 'D:\\Google Drive Phuquy19820\\00 Backup app ERP';
const SKIP = ['app_sessions']; // phiên đăng nhập, không cần lưu
const HIDE_IN_CSV = ['password_hash', 'token_hash'];
const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const log = (msg) => {
  const line = `${day} ${pad(now.getHours())}:${pad(now.getMinutes())}  ${msg}`;
  console.log(line);
  try { fs.appendFileSync(path.join(DEST, 'nhat-ky-backup.txt'), line + '\r\n'); } catch (e) { /* thư mục đích chưa sẵn sàng */ }
};
const q = (name) => `"${name.replace(/"/g, '""')}"`;
const cell = (v) => (v === null || v === undefined ? '' : `"${(typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/"/g, '""')}"`);
const write = async (stream, text) => { if (!stream.write(text)) await once(stream, 'drain'); };

async function main() {
  fs.mkdirSync(DEST, { recursive: true });
  if (!process.env.DATABASE_URL) throw new Error('Thiếu DATABASE_URL trong file .env');
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 60000 });
  await db.connect();
  const tmp = path.join(DEST, `.dang-tao-${day}`);
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(path.join(tmp, 'excel'), { recursive: true });
    // một "ảnh chụp" nhất quán của toàn bộ dữ liệu
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tables = (await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name")).rows
      .map((r) => r.table_name).filter((t) => !SKIP.includes(t));
    const gz = zlib.createGzip();
    const out = fs.createWriteStream(path.join(tmp, 'du-lieu-day-du.jsonl.gz'));
    gz.pipe(out);
    let total = 0;
    for (const table of tables) {
      const cols = (await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position", [table])).rows
        .map((r) => r.column_name).filter((c) => !HIDE_IN_CSV.includes(c));
      const csv = fs.createWriteStream(path.join(tmp, 'excel', `${table}.csv`));
      await write(csv, '﻿' + cols.map(cell).join(',') + '\r\n');
      await db.query(`DECLARE c NO SCROLL CURSOR FOR SELECT row_to_json(t)::text AS j FROM public.${q(table)} t`);
      for (;;) {
        const { rows } = await db.query('FETCH 2000 FROM c');
        if (!rows.length) break;
        total += rows.length;
        await write(gz, rows.map((r) => `${table}\t${r.j}\n`).join(''));
        await write(csv, rows.map((r) => { const o = JSON.parse(r.j); return cols.map((c) => cell(o[c])).join(','); }).join('\r\n') + '\r\n');
      }
      await db.query('CLOSE c');
      csv.end();
      await finished(csv);
    }
    gz.end();
    await finished(out);
    await db.query('COMMIT');
    const final = path.join(DEST, day);
    fs.rmSync(final, { recursive: true, force: true }); // chạy lại trong cùng ngày thì thay bản của ngày đó
    fs.renameSync(tmp, final);
    const mb = (fs.statSync(path.join(final, 'du-lieu-day-du.jsonl.gz')).size / 1048576).toFixed(2);
    log(`OK: ${tables.length} bảng, ${total} dòng, file đầy đủ ${mb} MB -> ${final}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    await db.end().catch(() => {});
  }
}

main().catch((e) => { log('LỖI: ' + e.message); process.exit(1); });
