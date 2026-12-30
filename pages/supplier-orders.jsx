import React, { useState, useEffect, useCallback } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import BranchNav from '../components/BranchNav';
import { useBack } from '../components/BackButton';
import { useAuth } from '../components/AuthContext';
import { canDelete } from '../components/permissions';

const num = (n) => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const vn = (d) => String(d).split('-').reverse().join('/');
const money = (n) => Math.round(Number(n) || 0).toLocaleString('vi-VN');

export default function SupplierOrders() {
  const router = useRouter();
  const { branch } = router.query;
  const { user } = useAuth();
  const [branchInfo, setBranchInfo] = useState(null);
  const [list, setList] = useState(null);
  const [order, setOrder] = useState(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    if (branch) fetch(`/api/supplier-orders/${branch}`).then((r) => r.json()).then((j) => (j.success ? setList(j.data) : setError(j.message))).catch((e) => setError(e.message));
  }, [branch]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (branch) fetch(`/api/branches/${branch}`).then((r) => r.json()).then((d) => d.success && setBranchInfo(d.data)).catch(() => {}); }, [branch]);
  const open = async (id) => {
    const j = await (await fetch(`/api/supplier-orders/${branch}/${id}`)).json();
    if (j.success) { setOrder(j.data); setDirty(false); setMsg(''); window.scrollTo(0, 0); } else setError(j.message);
  };
  const setPrice = (i, v) => { setDirty(true); setMsg(''); setOrder((o) => ({ ...o, lines: o.lines.map((l, k) => (k === i ? { ...l, price: v.replace(/\D/g, '') === '' ? '' : Number(v.replace(/\D/g, '')) } : l)) })); };
  const savePrices = async () => {
    const j = await (await fetch(`/api/supplier-orders/${branch}/${order.id}/prices`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prices: order.lines.map((l) => ({ line: l.line, price: l.price })) }) })).json();
    setMsg((j.success ? '✅ ' : '❌ ') + j.message);
    if (j.success) { setDirty(false); load(); }
  };
  const remove = async (o) => {
    if (!window.confirm(`Xóa đơn ${o.orderNo} (${o.supplier})?\nSố lượng trong đơn sẽ trở lại mục "cần đặt". Số đơn không được cấp lại.`)) return;
    const j = await (await fetch(`/api/supplier-orders/${branch}/${o.id}`, { method: 'DELETE' })).json();
    if (j.success) { setOrder(null); load(); } else if (j.code !== 'NO_DELETE') window.alert('❌ ' + j.message);
  };
  useBack(!!order, () => setOrder(null));
  const branchName = branchInfo?.branch_name || branch;
  const needle = q.trim().toLowerCase();
  const rows = (list || []).filter((o) => !needle || `${o.orderNo} ${o.supplier}`.toLowerCase().includes(needle));

  return (
    <>
      <Head>
        <title>Đơn đặt hàng theo nhà cung cấp</title>
        <link href="https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css" rel="stylesheet" />
        <style>{'@media print { .no-print, nav, header { display: none !important; } body { background: #fff !important; } input { border: none !important; } input::placeholder { color: transparent; } }'}</style>
      </Head>
      <div className="min-h-screen bg-gray-100 text-sm">
        <header className="pl-14 pr-3 sm:px-6 py-3 text-center text-white" style={{ backgroundColor: '#1e3a8a' }}>
          <h1 className="text-lg font-bold tracking-wide">ĐƠN ĐẶT HÀNG THEO NHÀ CUNG CẤP</h1>
          <p className="text-xs opacity-80">Chi nhánh: {branchName}</p>
        </header>
        <BranchNav branch={branch} active="plan" branchName={branchInfo?.branch_name} />
        <div className="p-2 sm:p-4 space-y-2" style={{ maxWidth: 1100, margin: '0 auto' }}>
          {error && <p className="text-red-600 font-bold">❌ {error}</p>}
          {order ? (
            <>
              <div className="no-print bg-white border rounded px-3 py-2 flex flex-wrap items-center gap-2">
                <button onClick={() => setOrder(null)} className="px-3 py-1.5 rounded font-bold bg-blue-600 text-white">← Danh sách đơn</button>
                <button onClick={() => window.print()} className="px-3 py-1.5 rounded font-bold border bg-white">🖨 In đơn</button>
                <button onClick={savePrices} className={`px-3 py-1.5 rounded font-bold ${dirty ? 'bg-green-600 text-white' : 'border bg-white'}`}>💾 Lưu đơn giá</button>
                {dirty && <span className="text-orange-600 font-bold text-xs">Giá đã sửa, chưa lưu</span>}
                {msg && <span className="font-semibold">{msg}</span>}
                {canDelete(user) && <button onClick={() => remove(order)} className="ml-auto px-3 py-1.5 rounded font-bold bg-red-600 text-white">🗑 Xóa đơn</button>}
              </div>
              <div className="bg-white border rounded p-3 sm:p-6" style={{ fontFamily: 'Times New Roman, serif' }}>
                <h2 className="text-center font-bold text-xl mb-3">ĐƠN ĐẶT HÀNG</h2>
                <div className="flex flex-wrap justify-between gap-2 mb-1"><span>Số đơn: <b>{order.orderNo}</b></span><span>Ngày đặt hàng: <b>{vn(order.date)}</b></span><span>Chi nhánh: <b>{branchName}</b></span></div>
                <p className="mb-2">Nhà cung cấp: <b>{order.supplier}</b></p>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-sm">
                    <thead><tr className="bg-gray-100">{['STT', 'MÃ HÀNG', 'TÊN HÀNG', 'ĐVT', 'SỐ LƯỢNG', 'ĐƠN GIÁ', 'THÀNH TIỀN', 'GHI CHÚ'].map((h) => <th key={h} className="border border-black px-1 py-0.5">{h}</th>)}</tr></thead>
                    <tbody>
                      {order.lines.map((l, i) => (
                        <tr key={i}><td className="border border-black text-center">{i + 1}</td><td className="border border-black px-1 text-xs">{l.code}</td><td className="border border-black px-1">{l.name}</td><td className="border border-black text-center">{l.unit}</td><td className="border border-black text-right px-1 font-bold">{num(l.qty)}</td><td className="border border-black p-0" style={{ width: 110 }}><input inputMode="numeric" value={l.price === '' ? '' : money(l.price)} onChange={(e) => setPrice(i, e.target.value)} title={l.priceFrom ? `Giá mua gần nhất: ${l.priceFrom}` : 'Chưa từng mua mặt hàng này'} placeholder="nhập giá" className="w-full text-right px-1 outline-none bg-transparent" /></td><td className="border border-black text-right px-1">{l.price === '' ? '' : money(l.qty * l.price)}</td><td className="border border-black px-1 text-xs">{l.note}</td></tr>
                      ))}
                      <tr className="font-bold"><td colSpan={6} className="border border-black text-right px-1">TỔNG CỘNG (chưa gồm VAT)</td><td className="border border-black text-right px-1">{money(order.lines.reduce((a, l) => a + (l.price === '' ? 0 : l.qty * l.price), 0))}</td><td className="border border-black"></td></tr>
                    </tbody>
                  </table>
                </div>
                <p className="no-print mt-2 text-xs text-gray-500">Gom từ phiếu: {Array.from(new Set(order.lines.flatMap((l) => l.from.split(', ')).filter(Boolean))).join(', ')}</p>
                <div className="flex justify-between mt-6 px-6 text-center"><div><div className="font-bold">Người đặt hàng</div><div className="mt-10">{order.by}</div></div><div><div className="font-bold">Nhà cung cấp xác nhận</div></div></div>
              </div>
            </>
          ) : !list ? (!error && <p className="p-4 text-gray-600">Đang tải…</p>) : (
            <>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Tìm số đơn hoặc nhà cung cấp…" className="border rounded px-2 py-1 w-full sm:w-80" style={{ fontSize: 16 }} />
              <div className="bg-white border rounded overflow-auto">
                <table className="w-full border-collapse">
                  <thead className="bg-gray-100"><tr>{['Số đơn', 'Ngày', 'Nhà cung cấp', 'Số mặt hàng', 'Tổng tiền (đ)', 'Người lập'].map((h) => <th key={h} className="border px-2 py-1 text-left">{h}</th>)}</tr></thead>
                  <tbody>
                    {rows.map((o) => (
                      <tr key={o.id} className="hover:bg-blue-50 cursor-pointer" onClick={() => open(o.id)}><td className="border px-2 py-1 font-bold text-blue-700 whitespace-nowrap">{o.orderNo}</td><td className="border px-2 py-1">{vn(o.date)}</td><td className="border px-2 py-1">{o.supplier}</td><td className="border px-2 py-1 text-right">{o.lines}</td><td className="border px-2 py-1 text-right font-bold">{money(o.total)}</td><td className="border px-2 py-1">{o.by}</td></tr>
                    ))}
                    {rows.length === 0 && <tr><td colSpan={6} className="p-4 text-center text-gray-500">Chưa có đơn nào. Vào Kế hoạch mua → Tổng hợp đặt hàng theo ngày, chọn nhà cung cấp rồi bấm Lưu.</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
