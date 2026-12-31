import React, { useEffect, useState, useCallback } from 'react';
import { api, Kpi, Field, inputCls, Badge } from './ui';

const vn = (d) => (d ? String(d).split('-').reverse().join('/') : '—');
const STATUS = (c) => (c.status === 'revoked' ? ['Đã thu hồi', '#6b7280'] : c.status === 'locked' ? ['Đang khóa', '#dc2626'] : c.expired ? ['Hết hạn', '#b45309'] : ['Còn hiệu lực', '#16a34a']);
const CHECKS = ['Khách đã đặt bàn trước, dùng tại quán (không mang về)', 'Đúng chính chủ thẻ, khách tự thanh toán', 'Hóa đơn không áp dụng khuyến mãi khác, không giảm giá thẻ 8–10%', 'Chỉ 01 món thuộc trang Signature: Tokyo x Hà Nội / Cá Đuối Nhà Fen, giá 1.000đ'];

export default function CrmClub240({ isManager, go }) {
  const [d, setD] = useState(null);
  const [msg, setMsg] = useState('');
  const [tab, setTab] = useState('check');
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [pick, setPick] = useState(null);
  const [form, setForm] = useState({ issued: '', saleRef: '', note: '' });
  const [newCus, setNewCus] = useState({ name: '', phone: '' });
  const [lookup, setLookup] = useState('');
  const [use, setUse] = useState({ refNo: '', dish: '', date: '' });
  const [ok, setOk] = useState({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const j = await api('GET', '/api/crm/club240');
    if (j.success) setD(j.data); else setMsg('❌ ' + j.message);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined; }
    const t = setTimeout(async () => { const j = await api('GET', `/api/crm/club240/customers?q=${encodeURIComponent(q.trim())}`); if (j.success) setFound(j.data); }, 300);
    return () => clearTimeout(t);
  }, [q]);
  if (!d) return <p className="p-4 text-gray-500">{msg || 'Đang tải…'}</p>;

  const send = async (method, url, body) => {
    setBusy(true); setMsg('');
    const j = await api(method, url, body);
    setMsg(j.success ? '✅ ' + (j.message || 'Đã lưu') : '❌ ' + (j.message || 'Lỗi'));
    setBusy(false);
    if (j.success) await load();
    return j.success;
  };
  const issueDate = form.issued || (d.today < d.start ? d.start : d.today);
  const issue = async () => {
    if (!window.confirm(`Cấp thẻ ${String(d.nextNo).padStart(3, '0')}/240 cho ${pick.name} (${pick.phone || 'chưa có SĐT'}), ngày phát hành ${vn(issueDate)}?`)) return;
    if (await send('POST', '/api/crm/club240/cards', { customerId: pick.id, ...form, issued: issueDate })) { setPick(null); setQ(''); setForm({ issued: '', saleRef: '', note: '' }); }
  };
  const createCustomer = async () => {
    if (!newCus.name.trim() || !newCus.phone.trim()) { setMsg('❌ Nhập tên và số điện thoại khách'); return; }
    const j = await api('POST', '/api/crm/customers', { name: newCus.name, phone: newCus.phone, branchId: 'CN_HANOI', source: 'Thẻ 240' });
    if (j.success) { setPick({ id: j.data.id, name: newCus.name, phone: newCus.phone }); setNewCus({ name: '', phone: '' }); setMsg('✅ Đã tạo khách, bấm Cấp thẻ'); }
    else { setMsg('❌ ' + j.message + (j.data ? ' — tìm khách này ở ô tìm kiếm' : '')); }
  };

  const digits = lookup.replace(/\D/g, '');
  const card = !digits ? null : d.cards.find((c) => (digits.length >= 8 ? c.phone.replace(/\D/g, '') === digits : c.no === Number(digits.length === 6 && digits.endsWith('240') ? digits.slice(0, 3) : digits)));
  const useDate = use.date || d.today;
  const usedToday = card && d.uses.some((u) => !u.voided && u.code === card.code && u.date === useDate);
  const blocked = card && (card.status !== 'active' || card.expired || usedToday);
  const record = async () => {
    if (await send('POST', '/api/crm/club240/uses', { cardId: card.id, ...use, date: useDate, confirmed: true })) { setUse({ refNo: '', dish: '', date: '' }); setOk({}); setLookup(''); }
  };
  const setStatus = async (c, status) => {
    const reason = status === 'active' ? '' : window.prompt(`Lý do ${status === 'locked' ? 'khóa' : 'thu hồi'} thẻ ${c.code}:`);
    if (status !== 'active' && !reason) return;
    await send('PUT', `/api/crm/club240/cards/${c.id}`, { status, reason });
  };
  const weekAgo = new Date(Date.parse(d.today) - 6 * 86400000).toISOString().slice(0, 10);
  const th = (list) => <thead className="bg-gray-100"><tr>{list.map((h) => <th key={h} className="border px-2 py-1 text-left">{h}</th>)}</tr></thead>;

  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-lg font-extrabold">THE 240 MEMBER CLUB — FEN Izakaya</h2>
        <p className="text-xs text-gray-600">240 thẻ · giá 240.000đ (gồm VAT) · hiệu lực 240 ngày từ ngày phát hành · 1 lần/ngày, 1 hóa đơn · mua 1 món Signature hoặc Cá Đuối giá 1.000đ · áp dụng từ 01/01/2027.</p>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Kpi label="Thẻ đã cấp" value={`${d.cards.length}/${d.total}`} sub={d.nextNo ? `Số kế tiếp ${String(d.nextNo).padStart(3, '0')}/240` : 'Đã hết thẻ'} />
        <Kpi label="Cấp trong 7 ngày" value={d.cards.filter((c) => c.issued >= weekAgo && c.issued <= d.today).length} color="#16a34a" />
        <Kpi label="Lượt đã dùng" value={d.uses.filter((u) => !u.voided).length} color="#8b5cf6" />
        <Kpi label="Thẻ bán trên CUKCUK" value={d.sold} sub={d.sold !== d.cards.length ? '⚠ Lệch với số thẻ đã cấp' : 'Khớp'} color="#d97706" />
        <Kpi label="Hóa đơn cần đối soát" value={d.unmatched.length} color={d.unmatched.length ? '#dc2626' : '#16a34a'} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {[['check', '✔ Kiểm tra & dùng thẻ'], ['issue', '➕ Cấp thẻ'], ['cards', `💳 Danh sách thẻ (${d.cards.length})`], ['uses', '🧾 Lịch sử dùng'], ['audit', `⚠ Đối soát (${d.unmatched.length})`]].map(([k, l]) => (
          <button key={k} onClick={() => { setTab(k); setMsg(''); }} className={`px-4 py-2 rounded-lg font-bold ${tab === k ? 'bg-blue-700 text-white' : 'bg-white border'}`}>{l}</button>
        ))}
      </div>
      {msg && <p className="bg-white border rounded-lg px-3 py-2 font-bold">{msg}</p>}

      {tab === 'check' && (
        <div className="bg-white border rounded-xl p-4 space-y-3" style={{ maxWidth: 640 }}>
          <Field label="Mã thẻ (vd 001) hoặc số điện thoại chủ thẻ"><input value={lookup} onChange={(e) => { setLookup(e.target.value); setOk({}); setMsg(''); }} className={inputCls} style={{ fontSize: 18 }} inputMode="numeric" /></Field>
          {digits && !card && <p className="text-red-600 font-bold">Không tìm thấy thẻ — không áp dụng ưu đãi.</p>}
          {card && (
            <>
              <div className="border rounded-lg p-3">
                <p className="text-xl font-extrabold">{card.code} · {card.name} <Badge color={STATUS(card)[1]}>{STATUS(card)[0]}</Badge></p>
                <p>📞 {card.phone} · Phát hành {vn(card.issued)} · Hạn đến <b>{vn(card.expires)}</b> · Đã dùng {card.uses} lần{card.lastUse ? `, gần nhất ${vn(card.lastUse)}` : ''}</p>
                <button onClick={() => go('customer', card.customerId)} className="text-blue-700 underline text-xs">Xem hồ sơ khách</button>
              </div>
              {blocked ? <p className="text-red-600 font-bold">⛔ {usedToday ? 'Thẻ đã dùng trong ngày này' : STATUS(card)[0]} — không áp dụng ưu đãi, báo quản lý ca.</p> : (
                <>
                  {CHECKS.map((t, i) => <label key={t} className="flex gap-2 items-start"><input type="checkbox" className="mt-1" checked={!!ok[i]} onChange={(e) => setOk({ ...ok, [i]: e.target.checked })} /> <span>{t}</span></label>)}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Field label="Số hóa đơn CUKCUK *"><input value={use.refNo} onChange={(e) => setUse({ ...use, refNo: e.target.value })} className={inputCls} /></Field>
                    <Field label="Món 1.000đ"><input value={use.dish} onChange={(e) => setUse({ ...use, dish: e.target.value })} className={inputCls} /></Field>
                    <Field label="Ngày dùng"><input type="date" value={useDate} max={d.today} onChange={(e) => setUse({ ...use, date: e.target.value })} className={inputCls} /></Field>
                  </div>
                  <button disabled={busy || !CHECKS.every((_, i) => ok[i]) || !use.refNo.trim()} onClick={record} className="px-4 py-2 rounded-lg font-bold bg-green-600 text-white disabled:opacity-40">Ghi nhận lượt dùng</button>
                </>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'issue' && (
        <div className="bg-white border rounded-xl p-4 space-y-3" style={{ maxWidth: 640 }}>
          <p className="font-bold">Thẻ kế tiếp: <span className="text-2xl text-blue-700">{d.nextNo ? `${String(d.nextNo).padStart(3, '0')}/240` : 'đã hết'}</span></p>
          {pick ? (
            <p className="border rounded-lg p-2">Khách: <b>{pick.name}</b> · {pick.phone || 'chưa có SĐT'} <button onClick={() => setPick(null)} className="ml-2 text-red-600 underline">Đổi</button></p>
          ) : (
            <>
              <Field label="Tìm khách đã có (tên hoặc số điện thoại)"><input value={q} onChange={(e) => setQ(e.target.value)} className={inputCls} /></Field>
              {found.map((c) => <button key={c.id} onClick={() => setPick(c)} className="block w-full text-left border rounded-lg px-3 py-1.5 hover:bg-blue-50">{c.name} · {c.phone || 'chưa có SĐT'}</button>)}
              <div className="border-t pt-2 grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                <Field label="Hoặc khách mới: họ tên"><input value={newCus.name} onChange={(e) => setNewCus({ ...newCus, name: e.target.value })} className={inputCls} /></Field>
                <Field label="Số điện thoại"><input value={newCus.phone} onChange={(e) => setNewCus({ ...newCus, phone: e.target.value })} className={inputCls} inputMode="tel" /></Field>
                <button onClick={createCustomer} className="px-3 py-1.5 rounded-lg border font-bold">Tạo khách</button>
              </div>
            </>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Field label="Ngày phát hành"><input type="date" value={issueDate} min={d.start} onChange={(e) => setForm({ ...form, issued: e.target.value })} className={inputCls} /></Field>
            <Field label="Số hóa đơn bán thẻ"><input value={form.saleRef} onChange={(e) => setForm({ ...form, saleRef: e.target.value })} className={inputCls} /></Field>
            <Field label="Ghi chú"><input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={inputCls} /></Field>
          </div>
          <p className="text-xs text-gray-500">Không cấp thẻ cho nhân viên trong hệ thống Fen Group.</p>
          <button disabled={busy || !pick || !d.nextNo} onClick={issue} className="px-4 py-2 rounded-lg font-bold bg-blue-700 text-white disabled:opacity-40">Cấp thẻ</button>
        </div>
      )}

      {tab === 'cards' && (
        <div className="bg-white border rounded-xl overflow-auto">
          <table className="w-full border-collapse text-sm">{th(['Mã thẻ', 'Chủ thẻ', 'Điện thoại', 'Phát hành', 'Hết hạn', 'Lượt dùng', 'HĐ bán thẻ', 'Trạng thái', 'Ghi chú', ''])}
            <tbody>
              {d.cards.map((c) => (
                <tr key={c.id}>
                  <td className="border px-2 py-1 font-bold">{c.code}</td><td className="border px-2 py-1"><button onClick={() => go('customer', c.customerId)} className="text-blue-700 underline">{c.name}</button></td>
                  <td className="border px-2 py-1">{c.phone}</td><td className="border px-2 py-1">{vn(c.issued)}</td><td className="border px-2 py-1">{vn(c.expires)}</td><td className="border px-2 py-1 text-right">{c.uses}</td>
                  <td className="border px-2 py-1">{c.saleRef}</td><td className="border px-2 py-1"><Badge color={STATUS(c)[1]}>{STATUS(c)[0]}</Badge></td><td className="border px-2 py-1 text-xs">{c.note}</td>
                  <td className="border px-2 py-1 whitespace-nowrap">
                    {isManager && (c.status === 'active' ? <button onClick={() => setStatus(c, 'locked')} className="text-orange-600 underline mr-2">Khóa</button> : <button onClick={() => setStatus(c, 'active')} className="text-green-700 underline mr-2">Mở lại</button>)}
                    {isManager && c.status !== 'revoked' && <button onClick={() => setStatus(c, 'revoked')} className="text-red-600 underline mr-2">Thu hồi</button>}
                    {isManager && c.uses === 0 && <button onClick={() => window.confirm(`Xóa thẻ ${c.code} nhập nhầm? Số này sẽ được cấp lại.`) && send('DELETE', `/api/crm/club240/cards/${c.id}`)} className="text-gray-500 underline">Xóa</button>}
                  </td>
                </tr>
              ))}
              {d.cards.length === 0 && <tr><td colSpan={10} className="p-4 text-center text-gray-500">Chưa cấp thẻ nào.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'uses' && (
        <div className="bg-white border rounded-xl overflow-auto">
          <table className="w-full border-collapse text-sm">{th(['Ngày', 'Mã thẻ', 'Chủ thẻ', 'Hóa đơn', 'Món', 'Người ghi', ''])}
            <tbody>
              {d.uses.map((u) => (
                <tr key={u.id} className={u.voided ? 'line-through text-gray-400' : ''}>
                  <td className="border px-2 py-1">{vn(u.date)}</td><td className="border px-2 py-1 font-bold">{u.code}</td><td className="border px-2 py-1">{u.name}</td><td className="border px-2 py-1">{u.refNo}</td><td className="border px-2 py-1">{u.dish}</td><td className="border px-2 py-1">{u.by}</td>
                  <td className="border px-2 py-1">{u.voided ? `Đã hủy: ${u.reason}` : isManager && <button onClick={() => { const reason = window.prompt('Lý do hủy lượt dùng:'); if (reason) send('POST', `/api/crm/club240/uses/${u.id}/void`, { reason }); }} className="text-red-600 underline">Hủy</button>}</td>
                </tr>
              ))}
              {d.uses.length === 0 && <tr><td colSpan={7} className="p-4 text-center text-gray-500">Chưa có lượt dùng nào.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white border rounded-xl overflow-auto p-3 space-y-2">
          <p className="text-sm">Hóa đơn trên CUKCUK (đã đồng bộ, từ 01/01/2027) có món giá <b>1.000đ</b> nhưng <b>chưa ghi lượt thẻ</b> nào.</p>
          <table className="w-full border-collapse text-sm">{th(['Ngày', 'Hóa đơn', 'Món 1.000đ', 'Khách trên hóa đơn'])}
            <tbody>
              {d.unmatched.map((u) => <tr key={u.refNo}><td className="border px-2 py-1">{vn(u.date)}</td><td className="border px-2 py-1 font-bold">{u.refNo}</td><td className="border px-2 py-1">{u.dishes}</td><td className="border px-2 py-1">{u.customer}</td></tr>)}
              {d.unmatched.length === 0 && <tr><td colSpan={4} className="p-4 text-center text-gray-500">Không có hóa đơn nào cần đối soát.</td></tr>}
            </tbody>
          </table>
          {d.overQty.length > 0 && <p className="text-red-600 font-bold text-sm">⚠ Hóa đơn có hơn 1 món giá 1.000đ: {d.overQty.map((u) => `${u.refNo} (${u.dishes})`).join('; ')}</p>}
        </div>
      )}
    </div>
  );
}
