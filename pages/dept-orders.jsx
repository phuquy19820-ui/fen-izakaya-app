import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import BranchNav from '../components/BranchNav';
import { useBack } from '../components/BackButton';
import { useAuth } from '../components/AuthContext';
import { canDelete, canUse } from '../components/permissions';
import SupplierPlanner from '../components/SupplierPlanner';

const DEPT_TITLE = { kitchen: 'ĐƠN ĐẶT HÀNG BẾP', ops: 'ĐƠN ĐẶT HÀNG VẬN HÀNH' };
const STATUS = { new: ['Phiếu mới', '#6b7280'], saved: ['Đã lưu', '#16a34a'] };
const CYCLE_LABEL = { day: 'Hàng ngày', week: 'Hàng tuần', month: 'Hàng tháng' };
const CYCLE_COLOR = { day: '#16a34a', week: '#2563eb', month: '#b45309' };
const todayVn = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const vn = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const num = (n) => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const call = async (url, opts) => { const r = await fetch(url, opts); return r.json(); };
const jsonOpts = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function useMobile() {
  const [m, setM] = useState(false);
  useEffect(() => { const f = () => setM(window.innerWidth < 1024); f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return m;
}

// Bản nháp: số đang nhập được giữ trong máy để không mất khi chuyển app (Zalo…) và trình duyệt tải lại trang
const DRAFT = 'deptDraft:';
const readDraft = (key) => { try { return JSON.parse(window.localStorage.getItem(key)) || null; } catch (e) { return null; } };
const writeDraft = (key, d) => { try { window.localStorage.setItem(key, JSON.stringify({ ...d, at: Date.now() })); } catch (e) { /* hết chỗ / bị chặn */ } };
const dropDraft = (key) => { try { window.localStorage.removeItem(key); } catch (e) { /* bỏ qua */ } };
// Bản nháp mới nhất (trong 2 ngày gần đây) của một bộ phận: { date, id }
function latestDraft(branch, dept) {
  const prefix = `${DRAFT}${branch}:${dept}:`;
  let best = null; let at = Date.now() - 2 * 24 * 3600 * 1000;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(prefix)) continue;
      const d = readDraft(k);
      if (d && d.at > at) { at = d.at; best = k.slice(prefix.length); }
    }
  } catch (e) { return null; }
  if (!best) return null;
  const [date, id] = best.split('#');
  return { date, id: Number(id) || null };
}
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// ===== Phiếu đặt hàng (đúng mẫu giấy: STT - Tên hàng - [Quy cách] - ĐVT - Số lượng tồn - Số lượng đặt) =====
// Phiếu liệt kê sẵn tất cả NVL theo nhóm hàng CUKCUK. Chỉ các mã có số lượng đặt mới được lưu.
function OrderForm({ branch, branchName, dept, goDate, date, orderId, onSaved, onNew, onOpen }) {
  const [order, setOrder] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [q, setQ] = useState('');
  const [onlyOrdered, setOnlyOrdered] = useState(false);
  const [cycleF, setCycleF] = useState('');
  const mobile = useMobile();
  const draftKey = `${DRAFT}${branch}:${dept}:${date}${orderId ? `#${orderId}` : ''}`;
  const seq = useRef(0);
  const load = useCallback(() => {
    const n = ++seq.current;
    setOrder(null); setDirty(false); setMsg('');
    call(`/api/dept-orders/${branch}/${dept}/${date}${orderId ? `?id=${orderId}` : ''}`).then((j) => {
      if (n !== seq.current) return;
      if (!j.success) { setMsg(j.message); return; }
      const d = readDraft(draftKey);
      if (!d) { setOrder(j.data); return; }
      const vals = d.vals || {};
      setOrder({ ...j.data, note: d.note !== undefined ? d.note : j.data.note, groups: j.data.groups.map((g) => ({ ...g, items: g.items.map((it) => (vals[it.materialId] ? { ...it, ...vals[it.materialId] } : it)) })) });
      setDirty(true);
      setMsg('♻️ Đã khôi phục số liệu đang nhập dở (chưa lưu). Kiểm tra lại rồi bấm "Lưu phiếu đặt hàng".');
    }).catch((e) => { if (n === seq.current) setMsg(e.message); });
  }, [branch, dept, date, orderId, draftKey]);
  useEffect(() => { if (branch) load(); }, [load, branch]);

  const discard = () => { if (window.confirm('Bỏ toàn bộ số liệu đang nhập chưa lưu?')) { dropDraft(draftKey); load(); } };
  const setNote = (v) => { setDirty(true); writeDraft(draftKey, { ...(readDraft(draftKey) || {}), note: v }); setOrder((o) => ({ ...o, note: v })); };
  const setVal = (gi, ii, key, v) => {
    const id = order.groups[gi].items[ii].materialId;
    const d = readDraft(draftKey) || {};
    writeDraft(draftKey, { ...d, vals: { ...(d.vals || {}), [id]: { ...((d.vals || {})[id] || {}), [key]: v } } });
    setDirty(true); setOrder((o) => ({ ...o, groups: o.groups.map((g, a) => (a !== gi ? g : { ...g, items: g.items.map((it, b) => (b !== ii ? it : { ...it, [key]: v })) })) })); };
  // Đổi chu kỳ đặt hàng của một mã (gi, ii) hoặc cả nhóm (ii = -1): lưu ngay, không cần bấm Lưu phiếu
  const setCycle = async (gi, ii, cycle) => {
    const g = order.groups[gi];
    const targets = ii >= 0 ? [g.items[ii]] : g.items.filter(show);
    setOrder((o) => ({ ...o, groups: o.groups.map((x, a) => (a !== gi ? x : { ...x, items: x.items.map((it, b) => ((ii >= 0 ? b === ii : targets.includes(it)) ? { ...it, cycle, cycleSet: true } : it)) })) }));
    const j = await call(`/api/dept-orders/cycles/${branch}`, jsonOpts('PUT', { items: targets.map((it) => ({ materialId: it.materialId, cycle })) }));
    setMsg(j.success ? `✅ ${j.message} → ${CYCLE_LABEL[cycle]}` : '❌ ' + j.message);
  };
  const save = async () => {
    setBusy(true); setMsg('');
    let j;
    const lines = order.groups.flatMap((g) => g.items.filter((it) => Number(it.orderQty) > 0).map((it) => ({ materialId: it.materialId, name: it.name, spec: it.spec, unit: it.unit, group: g.name, stockQty: it.stockQty, orderQty: it.orderQty, note: it.note })));
    const d = readDraft(draftKey) || {};
    const clientKey = d.key || newKey();
    writeDraft(draftKey, { ...d, key: clientKey });
    try { j = await call(`/api/dept-orders/${branch}/${dept}/${date}`, jsonOpts('PUT', { lines, note: order.note, id: orderId || undefined, clientKey })); }
    catch (e) { j = { success: false, message: 'Mất kết nối, chưa lưu được. Số đã nhập vẫn được giữ trên máy, hãy bấm Lưu lại.' }; }
    setBusy(false);
    if (j.success) { dropDraft(draftKey); setDirty(false); onSaved(j.message, j.data.id); } else setMsg('❌ ' + j.message);
  };
  if (!order) return <p className="p-4 text-gray-600">{msg || 'Đang tải danh mục NVL…'}</p>;
  const st = STATUS[order.status] || STATUS.new;
  const total = order.groups.reduce((a, g) => a + g.items.filter((it) => Number(it.orderQty) > 0).length, 0);
  const withSpec = dept === 'kitchen';
  const needle = q.trim().toLowerCase();
  const show = (it) => (!needle || it.name.toLowerCase().includes(needle) || String(it.code || '').toLowerCase().includes(needle)) && (!onlyOrdered || Number(it.orderQty) > 0) && (!cycleF || it.cycle === cycleF);

  return (
    <div className="space-y-2">
      <div className="no-print bg-white border rounded px-3 py-2 flex flex-wrap items-center gap-2" style={mobile ? { fontSize: 16 } : undefined}>
        <button onClick={() => goDate(addDays(date, -1))} className="px-2 py-1 border rounded font-bold">◀</button>
        <input type="date" value={date} onChange={(e) => e.target.value && goDate(e.target.value)} className="border rounded px-2 py-1" />
        <button onClick={() => goDate(addDays(date, 1))} className="px-2 py-1 border rounded font-bold">▶</button>
        <button onClick={() => goDate(todayVn())} className="px-2 py-1 border rounded font-bold">Hôm nay</button>
        <span className="px-2 py-1 rounded font-bold text-white text-xs" style={{ background: st[1] }}>{st[0]}</span>
        <span className="text-xs text-gray-600"><b>{total}</b> mặt hàng đã đặt</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Tìm tên hoặc mã hàng…" className="border rounded px-2 py-1 w-full sm:w-56" style={{ fontSize: 16 }} />
        <select value={cycleF} onChange={(e) => setCycleF(e.target.value)} className="border rounded px-2 py-1 text-xs" title="Lọc theo chu kỳ đặt hàng">
          <option value="">Chu kỳ: Tất cả</option><option value="day">Hàng ngày</option><option value="week">Hàng tuần</option><option value="month">Hàng tháng</option>
        </select>
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={onlyOrdered} onChange={(e) => setOnlyOrdered(e.target.checked)} /> Chỉ hiện mã đã đặt</label>
        <div className="ml-auto flex flex-wrap gap-2" style={mobile ? { display: 'none' } : undefined}>
          <button disabled={busy} onClick={save} className="px-4 py-1.5 rounded font-bold bg-green-600 text-white disabled:opacity-50">{busy ? '⏳ Đang lưu…' : '💾 Lưu phiếu đặt hàng'}</button>
          <button onClick={() => window.print()} className="px-3 py-1.5 rounded font-bold border bg-white">🖨 In phiếu</button>
        </div>
      </div>
      {orderId ? (
        <p className="no-print bg-blue-50 border border-blue-300 rounded px-3 py-2 text-sm">✏️ Đang <b>sửa phiếu {order.orderNo}</b> — bấm Lưu sẽ cập nhật đúng phiếu này. <button onClick={onNew} className="underline text-blue-700 font-bold ml-1">➕ Tạo phiếu mới</button></p>
      ) : (order.others || []).length > 0 && (
        <p className="no-print bg-blue-50 border border-blue-300 rounded px-3 py-2 text-sm">Đây là <b>phiếu mới</b> (số phiếu tự cấp khi lưu). Ngày này đã có: {order.others.map((x) => <button key={x.id} onClick={() => onOpen(x.id)} className="underline text-blue-700 font-bold mr-2">{x.orderNo} ({x.items} mã{x.time ? `, ${x.time}` : ''})</button>)}</p>
      )}
      {msg && <p className="no-print text-sm font-semibold">{msg}</p>}
      {dirty && <p className="no-print text-xs text-orange-600 font-bold">Có thay đổi chưa lưu — bấm "Lưu phiếu đặt hàng". Chỉ các mã có số lượng đặt mới được lưu và cộng vào báo cáo. Số đang nhập được giữ tạm trên máy này. <button onClick={discard} className="underline text-red-600 ml-1">Bỏ số đang nhập</button></p>}
      {order.groups.length === 0 && <p className="no-print bg-yellow-50 border border-yellow-300 rounded p-3 text-sm">Chưa có NVL / hàng hóa nào thuộc phiếu này trong chi nhánh. Hãy đồng bộ CUKCUK (có báo cáo tồn kho) để có danh mục.</p>}

      {mobile ? (
        <div className="bg-white border rounded" style={{ paddingBottom: 70 }}>
          <div className="px-3 py-2 border-b text-center">
            <div className="font-bold" style={{ fontFamily: 'Times New Roman, serif', fontSize: 17 }}>{DEPT_TITLE[dept]}</div>
            <div className="text-xs text-gray-600">Ngày đặt hàng: <b>{vn(date)}</b> · Chi nhánh: <b>{branchName}</b></div>
          </div>
          {order.groups.map((g, gi) => {
            const rows = g.items.map((it, ii) => ({ it, ii })).filter(({ it }) => show(it));
            if (rows.length === 0) return null;
            return (
              <div key={gi}>
                <div className="sticky bg-gray-100 border-y px-3 py-1.5 flex items-center gap-2" style={{ top: 0, zIndex: 5 }}>
                  <b className="flex-1 text-sm">{g.name.toUpperCase()} <span className="font-normal text-gray-500">({rows.length})</span></b>
                  <select value="" onChange={(e) => e.target.value && setCycle(gi, -1, e.target.value)} className="border rounded text-xs px-1 py-1" style={{ fontSize: 16, maxWidth: 150 }}>
                    <option value="">Chu kỳ cả nhóm…</option><option value="day">Hàng ngày</option><option value="week">Hàng tuần</option><option value="month">Hàng tháng</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2">
                {rows.map(({ it, ii }) => (
                  <div key={it.materialId} className={`min-w-0 px-3 py-2 border-b md:border-r ${Number(it.orderQty) > 0 ? 'bg-green-50' : ''}`}>
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold" style={{ fontSize: 15, lineHeight: 1.25 }}>{it.name}</div>
                        <div className="text-xs text-gray-500 break-all">{it.code}</div>
                        <div className="text-xs text-gray-700">ĐVT: <b>{it.unit}</b>{it.spec ? ` · Quy cách: ${it.spec}` : ''}</div>
                      </div>
                      <select value={it.cycle} onChange={(e) => setCycle(gi, ii, e.target.value)} className="border rounded px-1 py-1 font-bold" style={{ fontSize: 14, color: CYCLE_COLOR[it.cycle] }}>
                        <option value="day">Ngày</option><option value="week">Tuần</option><option value="month">Tháng</option>
                      </select>
                    </div>
                    <input value={it.note || ''} onChange={(e) => setVal(gi, ii, 'note', e.target.value)} placeholder="Ghi chú cho thu mua (nếu cần)" maxLength={300} className="w-full border rounded px-2 py-1 mt-1.5" style={{ fontSize: 16, order: 2 }} />
                    <div className="flex gap-3 mt-1.5">
                      <label className="flex-1 text-xs text-gray-600">Tồn
                        <input type="number" step="any" min="0" inputMode="decimal" value={it.stockQty} onChange={(e) => setVal(gi, ii, 'stockQty', e.target.value)} className="w-full border rounded px-2 text-right" style={{ fontSize: 18, height: 42 }} />
                      </label>
                      <label className="flex-1 text-xs font-bold text-green-800">Đặt
                        <input type="number" step="any" min="0" inputMode="decimal" value={it.orderQty} onChange={(e) => setVal(gi, ii, 'orderQty', e.target.value)} className={`w-full border-2 rounded px-2 text-right font-bold ${Number(it.orderQty) > 0 ? 'border-green-500 bg-white' : 'border-gray-300'}`} style={{ fontSize: 18, height: 42 }} />
                      </label>
                    </div>
                  </div>
                ))}
                </div>
              </div>
            );
          })}
          <div className="px-3 py-2"><input value={order.note || ''} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú thêm (nếu có)" className="border rounded w-full px-2 py-2" style={{ fontSize: 16 }} /></div>
          <div className="fixed left-0 right-0 bottom-0 bg-white border-t px-3 py-2 flex items-center gap-3" style={{ zIndex: 40, paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}>
            <div className="text-xs text-gray-600"><b className="text-base text-green-700">{total}</b><br />mã đã đặt</div>
            <button disabled={busy} onClick={save} className="flex-1 rounded-lg font-bold bg-green-600 text-white disabled:opacity-50" style={{ height: 46, fontSize: 16 }}>{busy ? '⏳ Đang lưu…' : '💾 Lưu phiếu đặt hàng'}</button>
          </div>
        </div>
      ) : (
      <div className="order-sheet bg-white border rounded p-6 mx-auto" style={{ maxWidth: 860 }}>
        <h1 className="text-center font-bold text-xl mb-4" style={{ fontFamily: 'Times New Roman, serif' }}>{DEPT_TITLE[dept]}</h1>
        <div className="flex justify-between text-sm mb-1" style={{ fontFamily: 'Times New Roman, serif' }}>
          <span>Ngày đặt hàng: <b>{vn(date)}</b></span>
          <span>Chi nhánh: <b>{branchName}</b></span>
        </div>
        <table className="w-full border-collapse text-sm" style={{ fontFamily: 'Times New Roman, serif' }}>
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-black px-1 py-0.5 w-10">STT</th>
              <th className="border border-black px-1 py-0.5" style={{ width: 92 }}>MÃ HÀNG</th>
              <th className="border border-black px-1 py-0.5">TÊN HÀNG</th>
              {withSpec && <th className="border border-black px-1 py-0.5" style={{ width: 130 }}>QUY CÁCH</th>}
              <th className="border border-black px-1 py-0.5" style={{ width: withSpec ? 64 : 170 }}>ĐVT</th>
              <th className="border border-black px-1 py-0.5" style={{ width: 96 }}>CHU KỲ ĐẶT</th>
              <th className="border border-black px-1 py-0.5" style={{ width: 92 }}>Số lượng TỒN</th>
              <th className="border border-black px-1 py-0.5" style={{ width: 92 }}>Số lượng ĐẶT</th>
              <th className="border border-black px-1 py-0.5" style={{ width: 170 }}>GHI CHÚ</th>
            </tr>
          </thead>
          <tbody>
            {order.groups.map((g, gi) => {
              const rows = g.items.map((it, ii) => ({ it, ii })).filter(({ it }) => show(it));
              if (rows.length === 0) return null;
              const gOrdered = g.items.some((it) => Number(it.orderQty) > 0);
              return (
                <React.Fragment key={gi}>
                  <tr className={gOrdered ? '' : 'print-hide'}><td colSpan={withSpec ? 9 : 8} className="border border-black text-center font-bold py-0.5 bg-gray-50">{g.name.toUpperCase()}
                    <select value="" onChange={(e) => e.target.value && setCycle(gi, -1, e.target.value)} className="no-print ml-3 border rounded text-xs font-normal px-1" title="Đặt cùng một chu kỳ cho tất cả mã đang hiển thị trong nhóm">
                      <option value="">Đặt chu kỳ cả nhóm…</option><option value="day">Hàng ngày</option><option value="week">Hàng tuần</option><option value="month">Hàng tháng</option>
                    </select></td></tr>
                  {rows.map(({ it, ii }, n) => (
                    <tr key={it.materialId} className={Number(it.orderQty) > 0 ? '' : 'print-hide'}>
                      <td className="border border-black text-center">{n + 1}</td>
                      <td className="border border-black px-1 text-xs">{it.code}</td>
                      <td className="border border-black px-1">{it.name}</td>
                      {withSpec && <td className="border border-black px-1">{it.spec}</td>}
                      <td className="border border-black text-center">{withSpec ? it.unit : `${it.unit}${it.spec ? ` (${it.spec})` : ''}`}</td>
                      <td className="border border-black p-0 text-center">
                        <select value={it.cycle} onChange={(e) => setCycle(gi, ii, e.target.value)} className="w-full text-xs font-bold bg-transparent text-center outline-none cycle-sel" style={{ color: CYCLE_COLOR[it.cycle] }} title={it.cycleSet ? 'Chu kỳ do thu mua thiết lập' : 'Chu kỳ gợi ý theo nhóm hàng — chọn lại để cố định'}>
                          <option value="day">Hàng ngày</option><option value="week">Hàng tuần</option><option value="month">Hàng tháng</option>
                        </select>
                      </td>
                      {['stockQty', 'orderQty'].map((k) => (
                        <td key={k} className="border border-black p-0">
                          <input type="number" step="any" min="0" inputMode="decimal" value={it[k]} onChange={(e) => setVal(gi, ii, k, e.target.value)} onFocus={(e) => e.target.select()}
                            className={`w-full text-right px-1 py-0.5 bg-transparent outline-none ${k === 'orderQty' && Number(it[k]) > 0 ? 'font-bold bg-green-100' : ''}`} />
                        </td>
                      ))}
                      <td className="border border-black p-0"><input value={it.note || ''} onChange={(e) => setVal(gi, ii, 'note', e.target.value)} maxLength={300} className="w-full px-1 py-1 text-xs outline-none bg-transparent" title={it.note || ''} /></td>
                    </tr>
                  ))}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
        <div className="mt-2 text-sm" style={{ fontFamily: 'Times New Roman, serif' }}>
          <span className="no-print">Ghi chú: </span>
          <input value={order.note || ''} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú thêm (nếu có)" className="border-b w-4/5 outline-none px-1" />
        </div>
        <div className="flex justify-between mt-6 text-sm px-6 text-center" style={{ fontFamily: 'Times New Roman, serif' }}>
          <div><div className="font-bold">Nhân viên đặt hàng</div><div className="mt-10">{order.staffName || ''}</div></div>
          <div><div className="font-bold">Trưởng bộ phận</div><div className="mt-10"></div></div>
        </div>
      </div>
      )}
    </div>
  );
}

// ===== Trang kết quả sau khi lưu / chi tiết một phiếu: chỉ hiện các mã có số lượng đặt =====
function OrderView({ branch, branchName, dept, date, orderId, flash, onEdit, onBack, onNew }) {
  const { user } = useAuth();
  const [o, setO] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { setO(null); setErr(''); call(`/api/dept-orders/${branch}/${dept}/${date}?only=1&id=${orderId}`).then((j) => (j.success ? setO(j.data) : setErr(j.message))).catch((e) => setErr(e.message)); }, [branch, dept, date, orderId]);
  if (err) return <p className="p-4 text-red-600">{err}</p>;
  if (!o) return <p className="p-4 text-gray-600">Đang tải phiếu…</p>;
  const withSpec = dept === 'kitchen';
  let stt = 0;
  return (
    <div className="space-y-2">
      <div className="no-print bg-white border rounded px-3 py-2 flex flex-wrap items-center gap-2">
        {flash && <span className="text-sm font-semibold text-green-700 w-full">✅ {flash}</span>}
        <b>Phiếu {o.orderNo || '—'}</b><span>{vn(date)}</span>
        <span className="text-sm"><b>{o.itemCount}</b> mặt hàng cần đặt</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <button onClick={onNew} className="px-3 py-1.5 rounded font-bold bg-green-600 text-white">➕ Đơn mới</button>
          {o.status === 'saved' && <button onClick={onEdit} className="px-3 py-1.5 rounded font-bold border bg-white">✏️ Sửa phiếu</button>}
          <button onClick={() => window.print()} className="px-3 py-1.5 rounded font-bold border bg-white">🖨 In</button>
          {canDelete(user) && o.status === 'saved' && <button onClick={async () => { if (await delOrder(branch, { id: o.id, orderNo: o.orderNo, dept, date })) onBack(); }} className="px-3 py-1.5 rounded font-bold bg-red-600 text-white">🗑 Xóa phiếu</button>}
          <button onClick={onBack} className="px-3 py-1.5 rounded font-bold bg-blue-600 text-white">📋 Danh sách phiếu theo ngày</button>
        </div>
      </div>
      <div className="order-sheet bg-white border rounded p-2 sm:p-6 mx-auto" style={{ maxWidth: 860 }}>
        <h1 className="text-center font-bold text-xl mb-4" style={{ fontFamily: 'Times New Roman, serif' }}>{DEPT_TITLE[dept]}</h1>
        <div className="flex flex-wrap justify-between text-sm mb-1" style={{ fontFamily: 'Times New Roman, serif' }}>
          <span>Số phiếu: <b>{o.orderNo}</b></span><span>Ngày đặt hàng: <b>{vn(date)}</b></span><span>Chi nhánh: <b>{branchName}</b></span>
        </div>
        {o.groups.length === 0 ? <p className="p-6 text-center text-gray-500">Chưa có mặt hàng nào được đặt trong phiếu này.</p> : (
          <>
          <div className="ov-cards border rounded">
            {o.groups.map((g, gi) => (
              <div key={gi}>
                <div className="bg-gray-100 border-y px-2 py-1 font-bold text-sm">{g.name.toUpperCase()} <span className="font-normal text-gray-500">({g.items.length})</span></div>
                {g.items.map((it) => (
                  <div key={it.materialId} className="flex items-start gap-2 px-2 py-2 border-b">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold" style={{ fontSize: 15, lineHeight: 1.25 }}>{it.name}</div>
                      <div className="text-xs text-gray-500 break-all">{it.code}</div>
                      <div className="text-xs text-gray-700">{withSpec && it.spec ? `${it.spec} · ` : ''}<span style={{ color: CYCLE_COLOR[it.cycle] }}>{CYCLE_LABEL[it.cycle]}</span>{it.stockQty === '' ? '' : ` · Tồn: ${num(it.stockQty)}`}</div>
                      {it.note ? <div className="text-xs text-blue-800">📝 {it.note}</div> : null}
                    </div>
                    <div className="text-right whitespace-nowrap"><b className="text-green-700" style={{ fontSize: 18 }}>{num(it.orderQty)}</b> <span className="text-xs">{it.unit}</span></div>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="ov-table overflow-x-auto">
            <table className="w-full border-collapse text-sm" style={{ fontFamily: 'Times New Roman, serif', minWidth: 520 }}>
              <thead><tr className="bg-gray-100">
                <th className="border border-black px-1 py-0.5 w-10">STT</th><th className="border border-black px-1 py-0.5" style={{ width: 120 }}>MÃ HÀNG</th><th className="border border-black px-1 py-0.5">TÊN HÀNG</th>
                {withSpec && <th className="border border-black px-1 py-0.5" style={{ width: 110 }}>QUY CÁCH</th>}
                <th className="border border-black px-1 py-0.5" style={{ width: 60 }}>ĐVT</th><th className="border border-black px-1 py-0.5" style={{ width: 80 }}>CHU KỲ</th>
                <th className="border border-black px-1 py-0.5" style={{ width: 70 }}>TỒN</th><th className="border border-black px-1 py-0.5" style={{ width: 80 }}>SỐ LƯỢNG ĐẶT</th><th className="border border-black px-1 py-0.5" style={{ width: 150 }}>GHI CHÚ</th>
              </tr></thead>
              <tbody>
                {o.groups.map((g, gi) => (
                  <React.Fragment key={gi}>
                    <tr><td colSpan={withSpec ? 9 : 8} className="border border-black text-center font-bold py-0.5 bg-gray-50">{g.name.toUpperCase()}</td></tr>
                    {g.items.map((it) => (
                      <tr key={it.materialId}>
                        <td className="border border-black text-center">{++stt}</td>
                        <td className="border border-black px-1 text-xs">{it.code}</td>
                        <td className="border border-black px-1 font-medium">{it.name}</td>
                        {withSpec && <td className="border border-black px-1">{it.spec}</td>}
                        <td className="border border-black text-center">{it.unit}</td>
                        <td className="border border-black text-center text-xs font-bold" style={{ color: CYCLE_COLOR[it.cycle] }}>{CYCLE_LABEL[it.cycle]}</td>
                        <td className="border border-black text-right px-1">{it.stockQty === '' ? '' : num(it.stockQty)}</td>
                        <td className="border border-black text-right px-1 font-bold">{num(it.orderQty)}</td>
                        <td className="border border-black px-1 text-xs">{it.note}</td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        {o.note ? <p className="mt-2 text-sm" style={{ fontFamily: 'Times New Roman, serif' }}>Ghi chú: {o.note}</p> : null}
        <div className="flex justify-between mt-6 text-sm px-6 text-center" style={{ fontFamily: 'Times New Roman, serif' }}>
          <div><div className="font-bold">Nhân viên đặt hàng</div><div className="mt-10">{o.staffName || ''}</div></div>
          <div><div className="font-bold">Trưởng bộ phận</div><div className="mt-10"></div></div>
        </div>
      </div>
    </div>
  );
}

// ===== Tổng hợp theo ngày =====
const delOrder = async (branch, { id, orderNo, dept, date }) => {
  if (!window.confirm(`Xóa ${DEPT_TITLE[dept]} số ${orderNo} ngày ${vn(date)}?\nCác dòng đơn tương ứng trong Sổ theo dõi đơn đặt hàng và Theo dõi giao hàng Bếp cũng bị xóa. Không thể hoàn tác.`)) return false;
  const j = await call(`/api/dept-orders/order/${branch}/${id}`, { method: 'DELETE' });
  if (!j.success) { if (j.code !== 'NO_DELETE') window.alert('❌ ' + j.message); return false; }
  return true;
};

function Summary({ branch, open }) {
  const { user } = useAuth();
  const mayDelete = canDelete(user);
  const isBuyer = canUse(user, 'plan') || canUse(user, 'books'); // thu mua: được chọn nhà cung cấp và tạo đơn
  const [version, setVersion] = useState(0);
  const [from, setFrom] = useState(addDays(todayVn(), -6));
  const [to, setTo] = useState(todayVn());
  const [data, setData] = useState(null);
  const load = useCallback(() => { call(`/api/dept-orders/summary/${branch}?from=${from}&to=${to}`).then((j) => j.success && setData(j.data)); }, [branch, from, to]);
  useEffect(() => { load(); }, [load]);
  const items = useMemo(() => {
    const m = new Map();
    (data ? data.items : []).forEach((x) => { const k = (x.materialId || x.name) + '|' + x.unit; const a = m.get(k) || { name: x.name, unit: x.unit, group: x.group, kitchen: 0, ops: 0 }; a[x.dept] += x.qty; m.set(k, a); });
    return Array.from(m.values()).sort((a, b) => (a.group || '').localeCompare(b.group || '') || a.name.localeCompare(b.name));
  }, [data]);
  return (
    <div className="space-y-3">
      <div className="bg-white border rounded px-3 py-2 flex flex-wrap items-center gap-2">
        Từ <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="border rounded px-2 py-1" />
        đến <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="border rounded px-2 py-1" />
        <span className="text-xs text-gray-600">Bấm vào một phiếu để xem chi tiết các mặt hàng đã đặt. Số lượng này tự hiện ở cột "Bếp/VH đặt" trong tab Kế hoạch mua, Sổ theo dõi đơn đặt hàng và Theo dõi giao hàng Bếp.</span>
      </div>
      <div className="bg-white border rounded overflow-auto">
        <table className="w-full text-sm border-collapse">
          <thead className="bg-gray-100"><tr><th className="border px-2 py-1 text-left">Số phiếu</th><th className="border px-2 py-1 text-left">Ngày</th><th className="border px-2 py-1 text-left">Phiếu</th><th className="border px-2 py-1 text-left">Tình trạng</th><th className="border px-2 py-1 text-left">Nhân viên đặt</th><th className="border px-2 py-1 text-left">Thu mua</th><th className="border px-2 py-1 text-right">Số mặt hàng đặt</th>{mayDelete && <th className="border px-2 py-1 w-16">Xóa</th>}</tr></thead>
          <tbody>
            {(data ? data.orders : []).map((o) => (
              <tr key={o.id} className="hover:bg-blue-50 cursor-pointer" onClick={() => open(o.dept, o.date, o.id)}>
                <td className="border px-2 py-1 font-bold whitespace-nowrap">{o.orderNo}</td><td className="border px-2 py-1">{vn(o.date)}</td><td className="border px-2 py-1">{DEPT_TITLE[o.dept]}</td>
                <td className="border px-2 py-1"><b style={{ color: (STATUS[o.status] || STATUS.new)[1] }}>{(STATUS[o.status] || STATUS.new)[0]}</b></td>
                <td className="border px-2 py-1">{o.staff}</td><td className="border px-2 py-1 font-bold" style={{ color: o.handled === 'all' ? '#16a34a' : o.handled === 'part' ? '#b45309' : '#6b7280' }}>{o.handled === 'all' ? '✔ Đã xử lý' : o.handled === 'part' ? 'Xử lý một phần' : 'Chờ xử lý'}</td><td className="border px-2 py-1 text-right">{o.items}</td>
                {mayDelete && <td className="border px-2 py-1 text-center" onClick={(e) => e.stopPropagation()}><button onClick={async () => { if (await delOrder(branch, o)) { load(); setVersion((v) => v + 1); } }} className="bg-red-600 hover:bg-red-700 text-white px-2 rounded font-bold" title="Xóa phiếu">🗑</button></td>}
              </tr>
            ))}
            {data && data.orders.length === 0 && <tr><td colSpan={mayDelete ? 8 : 7} className="p-4 text-center text-gray-500">Chưa có phiếu nào trong khoảng ngày này.</td></tr>}
          </tbody>
        </table>
      </div>
      {isBuyer ? <SupplierPlanner branch={branch} from={from} to={to} version={version} onCreated={load} /> : (
      <div className="bg-white border rounded overflow-auto">
        <div className="px-3 py-2 font-bold">Tổng số lượng đặt theo mặt hàng</div>
        <table className="w-full text-sm border-collapse">
          <thead className="bg-gray-100"><tr><th className="border px-2 py-1 text-left">Nhóm</th><th className="border px-2 py-1 text-left">Tên hàng</th><th className="border px-2 py-1">ĐVT</th><th className="border px-2 py-1 text-right">Bếp đặt</th><th className="border px-2 py-1 text-right">Vận hành đặt</th><th className="border px-2 py-1 text-right">Tổng</th></tr></thead>
          <tbody>
            {items.map((x, i) => (
              <tr key={i}><td className="border px-2 py-1">{x.group}</td><td className="border px-2 py-1 font-medium">{x.name}</td><td className="border px-2 py-1 text-center">{x.unit}</td>
                <td className="border px-2 py-1 text-right">{x.kitchen ? num(x.kitchen) : ''}</td><td className="border px-2 py-1 text-right">{x.ops ? num(x.ops) : ''}</td><td className="border px-2 py-1 text-right font-bold">{num(x.kitchen + x.ops)}</td></tr>
            ))}
            {data && items.length === 0 && <tr><td colSpan={6} className="p-4 text-center text-gray-500">Chưa có số lượng đặt.</td></tr>}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
}

export default function DeptOrders() {
  const router = useRouter();
  const { branch } = router.query;
  const [branchInfo, setBranchInfo] = useState(null);
  const [tab, setTab] = useState('kitchen');
  const [date, setDate] = useState(todayVn());
  const [orderId, setOrderId] = useState(null);
  const [mode, setMode] = useState('edit');
  const [flash, setFlash] = useState('');
  useEffect(() => { const t = router.query.tab; if (t && ['kitchen', 'ops', 'summary'].includes(String(t))) setTab(String(t)); setMode('edit'); setOrderId(null); setFlash(''); }, [router.asPath]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (branch) fetch(`/api/branches/${branch}`).then((r) => r.json()).then((d) => d.success && setBranchInfo(d.data)).catch(() => {}); }, [branch]);
  // Trang bị tải lại (vd: chuyển sang Zalo rồi quay lại): mở đúng ngày của phiếu đang nhập dở
  useEffect(() => {
    if (!branch || mode !== 'edit' || (tab !== 'kitchen' && tab !== 'ops')) return;
    const d = latestDraft(branch, tab);
    if (d) { setDate(d.date); setOrderId(d.id); }
  }, [branch, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const changeDate = (d) => { setDate(d); setOrderId(null); };
  const newOrder = () => { setOrderId(null); setMode('edit'); setFlash(''); window.scrollTo(0, 0); };
  const openOrder = (dept, d, id) => { fromSummary.current = true; setDate(d); setOrderId(id); setTab(dept); setMode('view'); setFlash(''); if (typeof window !== 'undefined') window.history.replaceState(null, '', `?branch=${branch}&tab=${dept}`); };
  // Phiếu mở từ trang Tổng hợp thì Quay lại về Tổng hợp; phiếu vừa lưu / đang xem thì về phiếu nhập
  const fromSummary = useRef(false);
  useBack(mode === 'view' && tab !== 'summary', () => {
    setMode('edit'); setOrderId(null); setFlash('');
    if (fromSummary.current) { fromSummary.current = false; setTab('summary'); window.history.replaceState(null, '', `?branch=${branch}&tab=summary`); }
  });
  const titles = { kitchen: '📝 Phiếu đặt hàng Bếp', ops: '📝 Phiếu đặt hàng Vận hành', summary: '📋 Tổng hợp đặt hàng theo ngày' };
  return (
    <>
      <Head>
        <title>Đặt hàng Bếp / Vận hành</title>
        <link href="https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css" rel="stylesheet" />
        <style>{`@media print { .no-print, nav, header, .print-hide { display: none !important; } body { background: #fff !important; } .order-sheet { border: none !important; max-width: none !important; } input { border: none !important; background: transparent !important; } select.cycle-sel { appearance: none; -webkit-appearance: none; border: none !important; } }
          .ov-cards { display: none; }
          @media screen and (max-width: 1023px) { .ov-cards { display: block; } .ov-table { display: none; } .excel-fab { display: none !important; } }`}</style>
      </Head>
      <div className="min-h-screen bg-gray-100 text-sm" style={{ overflowX: 'hidden' }}>
        <header className="pl-14 pr-3 sm:px-6 py-3 text-center text-white" style={{ backgroundColor: '#1e3a8a' }}>
          <h1 className="text-lg font-bold tracking-wide">ĐẶT HÀNG BẾP / VẬN HÀNH</h1>
          <p className="text-xs opacity-80">Chi nhánh: {branchInfo?.branch_name || branch} · nhập tồn và số lượng đặt mỗi ngày</p>
        </header>
        <BranchNav branch={branch} active="orders" branchName={branchInfo?.branch_name} />
        <div className="p-2 sm:p-4 space-y-2" style={{ maxWidth: tab === 'summary' ? 1600 : 1200, margin: '0 auto', overflowX: 'hidden' }}>
          <h2 className="no-print font-bold text-base text-gray-800">{titles[tab]}</h2>
          {!branch ? <p>Chưa chọn chi nhánh.</p> : (tab === 'kitchen' || tab === 'ops') ? (mode === 'view' ? (
            <OrderView key={`${tab}-${orderId}`} branch={branch} branchName={branchInfo?.branch_name || branch} dept={tab} date={date} orderId={orderId} flash={flash} onNew={newOrder} onEdit={() => { setMode('edit'); setFlash(''); }} onBack={() => { setMode('edit'); setOrderId(null); setFlash(''); setTab('summary'); window.history.replaceState(null, '', `?branch=${branch}&tab=summary`); }} />
          ) : (
            <OrderForm key={`${tab}-${orderId || 'new'}`} branch={branch} branchName={branchInfo?.branch_name || branch} dept={tab} date={date} orderId={orderId} goDate={changeDate} onNew={newOrder} onOpen={(id) => { setOrderId(id); setMode('view'); window.scrollTo(0, 0); }} onSaved={(m, id) => { setFlash(m); setOrderId(id); setMode('view'); window.scrollTo(0, 0); }} />
          )
          ) : tab === 'summary' ? <Summary branch={branch} open={openOrder} /> : null}
        </div>
      </div>
    </>
  );
}
