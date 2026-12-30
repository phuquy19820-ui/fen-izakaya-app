import React, { useState, useEffect, useCallback } from 'react';

const num = (n) => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const CYCLE = { day: ['Ngày', '#16a34a'], week: ['Tuần', '#2563eb'], month: ['Tháng', '#b45309'] };

// Thu mua: chọn nhà cung cấp cho từng mặt hàng các bộ phận đặt, rồi tạo đơn theo nhà cung cấp
export default function SupplierPlanner({ branch, from, to, version, onCreated }) {
  const [data, setData] = useState(null);
  const [sup, setSup] = useState({});
  const [off, setOff] = useState({});
  const [cycle, setCycle] = useState('');
  const [onlyPending, setOnlyPending] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    fetch(`/api/supplier-orders/pending/${branch}?from=${from}&to=${to}`).then((r) => r.json()).then((j) => (j.success ? setData(j.data) : setMsg('❌ ' + j.message))).catch((e) => setMsg('❌ ' + e.message));
  }, [branch, from, to]);
  useEffect(() => { load(); }, [load, version]);
  if (!data) return <p className="p-3 text-gray-600">{msg || 'Đang tải danh sách hàng cần đặt…'}</p>;

  const rows = data.items.filter((r) => (!cycle || r.cycle === cycle) && (!onlyPending || r.pending > 0));
  const supplierOf = (r) => (sup[r.key] !== undefined ? sup[r.key] : r.supplier);
  const picked = rows.filter((r) => r.pending > 0 && !off[r.key]);
  const suppliers = new Set(picked.map((r) => supplierOf(r).trim()).filter(Boolean));
  const missing = picked.filter((r) => !supplierOf(r).trim()).length;

  const create = async () => {
    if (missing) { setMsg(`❌ Còn ${missing} mặt hàng chưa có nhà cung cấp — nhập tên hoặc bỏ tick các dòng đó.`); return; }
    if (!window.confirm(`Tạo ${suppliers.size} đơn đặt hàng cho ${picked.length} mặt hàng?`)) return;
    setBusy(true); setMsg('');
    try {
      const j = await (await fetch(`/api/supplier-orders/${branch}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to, items: picked.map((r) => ({ key: r.key, supplier: supplierOf(r) })) }) })).json();
      setMsg((j.success ? '✅ ' : '❌ ') + j.message);
      if (j.success) { load(); if (onCreated) onCreated(); }
    } catch (e) { setMsg('❌ Mất kết nối. Kiểm tra mục "Đơn đặt hàng theo nhà cung cấp" trước khi bấm lại.'); }
    setBusy(false);
  };

  return (
    <div className="bg-white border rounded">
      <div className="px-3 py-2 flex flex-wrap items-center gap-2 border-b">
        <b>Tổng số lượng đặt theo mặt hàng — chọn nhà cung cấp</b>
        <select value={cycle} onChange={(e) => setCycle(e.target.value)} className="border rounded px-2 py-1"><option value="">Chu kỳ: Tất cả</option><option value="day">Hàng ngày</option><option value="week">Hàng tuần</option><option value="month">Hàng tháng</option></select>
        <label className="flex items-center gap-1"><input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} /> Chỉ hàng còn cần đặt</label>
        <span className="ml-auto text-gray-600">{picked.length} mặt hàng · {suppliers.size} nhà cung cấp{missing ? ` · thiếu NCC: ${missing}` : ''}</span>
        <button disabled={busy || picked.length === 0} onClick={create} className="px-4 py-1.5 rounded font-bold bg-green-600 text-white disabled:opacity-50">{busy ? '⏳ Đang tạo…' : '💾 Lưu — tạo đơn theo nhà cung cấp'}</button>
      </div>
      {msg && <p className="px-3 py-1 font-semibold">{msg} {msg.startsWith('✅') && <a href={`/supplier-orders?branch=${branch}`} className="underline text-blue-700">Xem đơn đặt hàng theo nhà cung cấp →</a>}</p>}
      <datalist id="ncc-list">{data.suppliers.map((x) => <option key={x} value={x} />)}</datalist>
      <div className="overflow-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-gray-100"><tr>
            <th className="border px-2 py-1">Chọn</th>{['Chu kỳ', 'Nhóm', 'Tên hàng', 'ĐVT', 'Bếp đặt', 'Vận hành đặt', 'Tổng', 'Đã lên đơn', 'Cần đặt', 'Nhà cung cấp', 'Ghi chú của bộ phận'].map((h) => <th key={h} className="border px-2 py-1 text-left">{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={r.pending > 0 ? '' : 'text-gray-400'}>
                <td className="border px-2 py-1 text-center">{r.pending > 0 ? <input type="checkbox" checked={!off[r.key]} onChange={(e) => setOff({ ...off, [r.key]: !e.target.checked })} /> : '✔'}</td>
                <td className="border px-2 py-1 font-bold" style={{ color: CYCLE[r.cycle][1] }}>{CYCLE[r.cycle][0]}</td>
                <td className="border px-2 py-1">{r.group}</td><td className="border px-2 py-1 font-medium">{r.name}</td><td className="border px-2 py-1 text-center">{r.unit}</td>
                <td className="border px-2 py-1 text-right">{r.kitchen ? num(r.kitchen) : ''}</td><td className="border px-2 py-1 text-right">{r.ops ? num(r.ops) : ''}</td>
                <td className="border px-2 py-1 text-right">{num(r.total)}</td><td className="border px-2 py-1 text-right">{r.sent ? num(r.sent) : ''}</td>
                <td className="border px-2 py-1 text-right font-bold">{r.pending ? num(r.pending) : '—'}</td>
                <td className="border p-0" style={{ minWidth: 260 }}>
                  {r.pending > 0 && <input list="ncc-list" value={supplierOf(r)} onChange={(e) => setSup({ ...sup, [r.key]: e.target.value })} onFocus={(e) => e.target.select()} placeholder="Nhập / chọn nhà cung cấp" title={r.lastBought ? `Lần mua gần nhất ${r.lastBought}: ${r.supplier}` : 'Chưa từng mua mặt hàng này'} className={`w-full px-2 py-1 outline-none ${!supplierOf(r).trim() ? 'bg-red-50' : sup[r.key] !== undefined ? 'bg-yellow-50' : ''}`} />}
                </td>
                <td className="border px-2 py-1 text-xs">{r.notes.join('; ')}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={12} className="p-4 text-center text-gray-500">{onlyPending ? 'Không còn mặt hàng nào cần đặt trong khoảng ngày này.' : 'Chưa có mặt hàng nào được đặt.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="px-3 py-1 text-xs text-gray-500">Nhà cung cấp mặc định là nơi mua mặt hàng đó gần nhất (rê chuột để xem ngày). Muốn đổi, xóa ô rồi chọn hoặc gõ tên khác — ô vàng là đã sửa.</p>
    </div>
  );
}
