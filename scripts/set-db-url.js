// Cập nhật DATABASE_URL trong .env từ nội dung đang sao chép (clipboard), thử kết nối rồi chạy backup.
// Mật khẩu không được in ra màn hình. Chạy: node scripts/set-db-url.js
const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { Client } = require('pg');

(async () => {
  const clip = execFileSync('powershell', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], { encoding: 'utf8' });
  const url = (clip.match(/postgres(?:ql)?:\/\/[^\s"'`]+/) || [])[0];
  if (!url || /\*{3,}|•/.test(url)) throw new Error('Chưa thấy chuỗi kết nối trong clipboard. Hãy sao chép giá trị DATABASE_URL (bắt đầu bằng postgresql://) rồi chạy lại.');
  const db = new Client({ connectionString: url, connectionTimeoutMillis: 60000 });
  await db.connect();
  await db.query('SELECT 1');
  await db.end();
  const file = path.join(__dirname, '..', '.env');
  const lines = (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').split(/\r?\n/).filter((l) => !/^\s*DATABASE_URL\s*=/.test(l));
  fs.writeFileSync(file, [`DATABASE_URL=${url}`, ...lines].join('\r\n'));
  execFileSync('powershell', ['-NoProfile', '-Command', "Set-Clipboard -Value ' '"]);
  console.log('Kết nối thành công, đã lưu vào .env. Đang chạy backup...');
  process.exitCode = spawnSync(process.execPath, [path.join(__dirname, 'backup.js')], { stdio: 'inherit' }).status;
})().catch((e) => { console.error('LỖI: ' + e.message); process.exit(1); });
