import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';

const money = (n) => Math.round(Number(n) || 0).toLocaleString('vi-VN');
const num = (n) => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const vn = (d) => String(d).split('-').reverse().join('/');
// các trang có theo dõi mua hàng
const PAGES = ['/purchase-books', '/purchase-plan', '/suppliers', '/payables'];
const iso = (d) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);

function hint(r) {
  const x = r.price / r.median;
  if (x >= 20 || x <= 0.05) return 'Gần như chắc chắn nhập sai đơn vị / số lượng';
  return x > 1 ? 'Giá cao bất thường: nhập sai hoặc hàng khác quy cách (loại to / đặc biệt)' : 'Giá thấp bất thường: nhập sai hoặc hàng khác quy cách';
}

export default function PriceAlerts({ branch }) {
  const router = useRouter();
  const on = PAGES.includes(router.pathname);
  const [days, setDays] = useState('90');
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!on || !branch) return;
    const qs = days === 'all' ? '' : `?from=${iso(new Date(Date.now() - Number(days) * 86400e3))}`;
    fetch(`/api/price-alerts/${branch}${qs}`).then((r) => r.json()).then((j) => j.success && setData(j.data)).catch(() => {});
  }, [on, branch, days]);
  if (!on || !data) return null;
  const rows = data.rows;
  const vouchers = Array.from(new Set(rows.map((r) => r.refNo).filter(Boolean)));
  let lastDate = '';
  return (
    <div className="no-print w-full" style={{ order: 99 }}>
      <div className={`rounded border px-3 py-2 flex flex-wrap items-center gap-2 text-sm ${rows.length ? 'bg-red-50 border-red-300' : 'bg-green-50 border-green-300'}`}>
        <b className={rows.length ? 'text-red-700' : 'text-green-700'}>{rows.length ? `⚠️ ${rows.length} dòng mua hàng nghi nhập sai giá / khác quy cách (${vouchers.length} phiếu)` : '✅ Không có giá mua bất thường'}</b>
        <select value={days} onChange={(e) => setDays(e.target.value)} className="border rounded px-2 py-0.5 text-xs">
          <option value="7">7 ngày qua</option><option value="30">30 ngày qua</option><option value="90">90 ngày qua</option><option value="all">Toàn bộ</option>
        </select>
        {rows.length > 0 && <button onClick={() => setOpen((v) => !v)} className="font-bold text-blue-700 underline">{open ? 'Ẩn chi tiết' : 'Xem số phiếu theo ngày'}</button>}
      </div>
      {open && rows.length > 0 && (
        <div className="bg-white border border-red-300 rounded-b overflow-auto" style={{ maxHeight: 340 }}>
          <table className="w-full border-collapse text-xs">
            <thead className="bg-gray-100"><tr>{['Số phiếu', 'Nhà cung cấp', 'Mã hàng', 'Tên hàng', 'Số lượng nhập', 'Thành tiền', 'Đơn giá', 'Giá thường mua', 'Lệch', 'Khả năng'].map((h) => <th key={h} className="border px-2 py-1 text-left">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const head = r.date !== lastDate;
                lastDate = r.date;
                const x = r.price / r.median;
                return (
                  <React.Fragment key={i}>
                    {head && <tr className="bg-red-50"><td colSpan={10} className="border px-2 py-1 font-bold">📅 {vn(r.date)}</td></tr>}
                    <tr>
                      <td className="border px-2 py-1 font-bold text-blue-700 whitespace-nowrap">{r.refNo || '—'}</td>
                      <td className="border px-2 py-1">{r.supplier}</td><td className="border px-2 py-1">{r.code}</td><td className="border px-2 py-1">{r.name}</td>
                      <td className="border px-2 py-1 text-right whitespace-nowrap">{num(r.qty)} {r.unitSmall}</td>
                      <td className="border px-2 py-1 text-right">{money(r.amount)}</td>
                      <td className="border px-2 py-1 text-right font-bold whitespace-nowrap">{money(r.price)}/{r.unit}</td>
                      <td className="border px-2 py-1 text-right">{money(r.median)}</td>
                      <td className="border px-2 py-1 text-right font-bold whitespace-nowrap" style={{ color: x > 1 ? '#dc2626' : '#15803d' }}>{x >= 1 ? `×${num(Math.round(x * 10) / 10)}` : `÷${num(Math.round(10 / x) / 10)}`}</td>
                      <td className="border px-2 py-1">{hint(r)}</td>
                    </tr>
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          <p className="px-2 py-1 text-gray-500">Quy tắc: đơn giá cao gấp {num(data.factor)} lần trở lên, hoặc thấp hơn {num(data.factor)} lần so với giá thường mua của chính mã đó (mã đã mua từ 3 lần). Sửa phiếu trên CUKCUK rồi đồng bộ lại ngày đó.</p>
        </div>
      )}
    </div>
  );
}
