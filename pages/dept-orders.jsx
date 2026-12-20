import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import BranchNav from '../components/BranchNav';
import { useAuth } from '../components/AuthContext';

const DEPT_TITLE = { kitchen: 'ĐƠN ĐẶT HÀNG BẾP', ops: 'ĐƠN ĐẶT HÀNG VẬN HÀNH' };
const STATUS = { new: ['Chưa lập', '#6b7280'], draft: ['Bản nháp', '#d97706'], submitted: ['Đã gửi — chờ duyệt', '#2563eb'], approved: ['Đã duyệt', '#16a34a'] };
const todayVn = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const vn = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const num = (n) => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const isManager = (u) => !!u && (u.role === 'admin' || u.role === 'manager');
const call = async (url, opts) => { const r = await fetch(url, opts); return r.json(); };
const jsonOpts = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// ===== Phiếu đặt hàng (đúng mẫu giấy: STT - Tên hàng - [Quy cách] - ĐVT - Số lượng tồn - Số lượng đặt) =====
function OrderForm({ branch, branchName, dept, user, goDate, date }) {
  const [order, setOrder] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const load = useCallback(() => {
    setOrder(null); setDirty(false);
    call(`/api/dept-orders/${branch}/${dept}/${date}`).then((j) => (j.success ? setOrder(j.data) : setMsg(j.message))).catch((e) => setMsg(e.message));
  }, [branch, dept, date]);
  useEffect(() => { if (branch) load(); }, [load, branch]);

  const locked = order && order.status === 'approved' && !isManager(user);
  const setVal = (gi, ii, key, v) => { setDirty(true); setOrder((o) => ({ ...o, groups: o.groups.map((g, a) => (a !== gi ? g : { ...g, items: g.items.map((it, b) => (b !== ii ? it : { ...it, [key]: v })) })) })); };
  const linesOf = () => order.groups.flatMap((g) => g.items.map((it) => ({ itemId: it.id, materialId: it.materialId, name: it.name, spec: it.spec, unit: it.unit, group: g.name, stockQty: it.stockQty, orderQty: it.orderQty })));
  const act = async (action) => {
    setBusy(true); setMsg('');
    const j = await call(`/api/dept-orders/${branch}/${dept}/${date}`, jsonOpts('PUT', { action, lines: ['save', 'submit', 'approve'].includes(action) ? linesOf() : undefined, note: order.note }));
    setBusy(false);
    if (j.success) { setOrder(j.data); setDirty(false); setMsg('✅ ' + j.message); } else setMsg('❌ ' + j.message);
  };
  if (!order) return <p className="p-4 text-gray-600">{msg || 'Đang tải…'}</p>;
  const st = STATUS[order.status] || STATUS.new;
  const hasItems = order.groups.some((g) => g.items.length > 0);
  const total = order.groups.reduce((a, g) => a + g.items.filter((it) => Number(it.orderQty) > 0).length, 0);
  const withSpec = dept === 'kitchen';

  return (
    <div className="space-y-2">
      <div className="no-print bg-white border rounded px-3 py-2 flex flex-wrap items-center gap-2">
        <button onClick={() => goDate(addDays(date, -1))} className="px-2 py-1 border rounded font-bold">◀</button>
        <input type="date" value={date} onChange={(e) => e.target.value && goDate(e.target.value)} className="border rounded px-2 py-1" />
        <button onClick={() => goDate(addDays(date, 1))} className="px-2 py-1 border rounded font-bold">▶</button>
        <button onClick={() => goDate(todayVn())} className="px-2 py-1 border rounded font-bold">Hôm nay</button>
        <span className="px-2 py-1 rounded font-bold text-white text-xs" style={{ background: st[1] }}>{st[0]}</span>
        <span className="text-xs text-gray-600">{total} mặt hàng đã đặt</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {!locked && <button disabled={busy || !hasItems} onClick={() => act('save')} className="px-3 py-1.5 rounded font-bold border bg-white disabled:opacity-50">💾 Lưu nháp</button>}
          {!locked && <button disabled={busy || !hasItems} onClick={() => act('submit')} className="px-3 py-1.5 rounded font-bold bg-blue-600 text-white disabled:opacity-50">📤 Gửi phiếu đặt hàng</button>}
          {isManager(user) && order.status !== 'approved' && <button disabled={busy || !hasItems} onClick={() => act('approve')} className="px-3 py-1.5 rounded font-bold bg-green-600 text-white disabled:opacity-50">✔ Trưởng bộ phận duyệt</button>}
          {isManager(user) && order.status === 'approved' && <button disabled={busy} onClick={() => act('reopen')} className="px-3 py-1.5 rounded font-bold border bg-white">↩ Mở lại để sửa</button>}
          <button onClick={() => window.print()} className="px-3 py-1.5 rounded font-bold border bg-white">🖨 In phiếu</button>
        </div>
      </div>
      {msg && <p className="no-print text-sm font-semibold">{msg}</p>}
      {dirty && <p className="no-print text-xs text-orange-600 font-bold">Có thay đổi chưa lưu — bấm "Lưu nháp" hoặc "Gửi phiếu".</p>}
      {!hasItems && <p className="no-print bg-yellow-50 border border-yellow-300 rounded p-3 text-sm">Chưa có mặt hàng nào trong mẫu phiếu. {isManager(user) ? 'Vào "Thiết lập mẫu phiếu đặt hàng" để chọn mặt hàng cho từng nhóm.' : 'Nhờ Quản lý thiết lập mẫu phiếu.'}</p>}

      <div className="order-sheet bg-white border rounded p-6 mx-auto" style={{ maxWidth: 820 }}>
        <h1 className="text-center font-bold text-xl mb-4" style={{ fontFamily: 'Times New Roman, serif' }}>{DEPT_TITLE[dept]}</h1>
        <div className="flex justify-between text-sm mb-1" style={{ fontFamily: 'Times New Roman, serif' }}>
          <span>Ngày đặt hàng: <b>{vn(date)}</b></span>
          <span>Chi nhánh: <b>{branchName}</b></span>
        </div>
        <table className="w-full border-collapse text-sm" style={{ fontFamily: 'Times New Roman, serif' }}>
          <thead>
            <tr className="bg-gray-100">
              <th className="border border-black px-1 py-0.5 w-10">STT</th>
              <th className="border border-black px-1 py-0.5">TÊN HÀNG</th>
              {withSpec && <th className="border border-black px-1 py-0.5" style={{ width: 150 }}>QUY CÁCH</th>}
              <th className="border border-black px-1 py-0.5" style={{ width: withSpec ? 70 : 170 }}>ĐVT</th>
              <th className="border border-black px-1 py-0.5" style={{ width: 96 }}>Số lượng TỒN</th>
              <th className="border border-black px-1 py-0.5" style={{ width: 96 }}>Số lượng ĐẶT</th>
            </tr>
          </thead>
          <tbody>
            {order.groups.map((g, gi) => (
              <React.Fragment key={gi}>
                <tr><td colSpan={withSpec ? 6 : 5} className="border border-black text-center font-bold py-0.5">{g.name || 'NHÓM'}</td></tr>
                {g.items.map((it, ii) => (
                  <tr key={it.id}>
                    <td className="border border-black text-center">{ii + 1}</td>
                    <td className="border border-black px-1">{it.name}{it.removed ? <span className="text-red-600 text-xs"> (đã bỏ khỏi mẫu)</span> : ''}</td>
                    {withSpec && <td className="border border-black px-1">{it.spec}</td>}
                    <td className="border border-black text-center">{withSpec ? it.unit : `${it.unit}${it.spec ? ` (${it.spec})` : ''}`}</td>
                    {['stockQty', 'orderQty'].map((k) => (
                      <td key={k} className="border border-black p-0">
                        <input type="number" step="any" min="0" inputMode="decimal" disabled={locked} value={it[k]} onChange={(e) => setVal(gi, ii, k, e.target.value)} onFocus={(e) => e.target.select()}
                          className={`w-full text-right px-1 py-0.5 bg-transparent outline-none ${k === 'orderQty' && Number(it[k]) > 0 ? 'font-bold bg-green-50' : ''}`} />
                      </td>
                    ))}
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
        <div className="mt-2 text-sm" style={{ fontFamily: 'Times New Roman, serif' }}>
          <span className="no-print">Ghi chú: </span>
          <input value={order.note || ''} disabled={locked} onChange={(e) => { setDirty(true); setOrder({ ...order, note: e.target.value }); }} placeholder="Ghi chú thêm (nếu có)" className="border-b w-4/5 outline-none px-1" />
        </div>
        <div className="flex justify-between mt-6 text-sm px-6 text-center" style={{ fontFamily: 'Times New Roman, serif' }}>
          <div><div className="font-bold">Nhân viên đặt hàng</div><div className="mt-10">{order.staffName || ''}</div></div>
          <div><div className="font-bold">Trưởng bộ phận</div><div className="mt-10">{order.approvedBy || ''}</div></div>
        </div>
      </div>
    </div>
  );
}

// ===== Thiết lập mẫu phiếu (Quản lý / Admin) =====
function Setup({ branch, user }) {
  const [dept, setDept] = useState('kitchen');
  const [groups, setGroups] = useState(null);
  const [mats, setMats] = useState([]);
  const [msg, setMsg] = useState('');
  const [pick, setPick] = useState({});
  const [q, setQ] = useState({});
  useEffect(() => { call(`/api/dept-orders/materials/${branch}`).then((j) => j.success && setMats(j.data)); }, [branch]);
  useEffect(() => { setGroups(null); setMsg(''); call(`/api/dept-orders/template/${branch}/${dept}`).then((j) => (j.success ? setGroups(j.data.groups) : setMsg(j.message))); }, [branch, dept]);
  if (!isManager(user)) return <p className="bg-white border rounded p-4">Chỉ Quản lý/Admin được thiết lập mẫu phiếu.</p>;
  if (!groups) return <p className="p-4 text-gray-600">{msg || 'Đang tải…'}</p>;
  const upd = (gi, fn) => setGroups((gs) => gs.map((g, a) => (a === gi ? fn(g) : g)));
  const move = (arr, i, d) => { const a = arr.slice(); const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };
  const addMat = (gi, m) => upd(gi, (g) => ({ ...g, items: [...g.items, { id: 0, materialId: m.materialId, name: m.name, spec: '', unit: m.unit }] }));
  const save = async () => { const j = await call(`/api/dept-orders/template/${branch}/${dept}`, jsonOpts('PUT', { groups })); setMsg(j.success ? '✅ ' + j.message : '❌ ' + j.message); if (j.success) setGroups(j.data.groups); };
  const cell = 'border rounded px-1 py-0.5 text-sm w-full';
  return (
    <div className="space-y-3">
      <div className="bg-white border rounded px-3 py-2 flex flex-wrap items-center gap-2">
        {Object.entries(DEPT_TITLE).map(([k, t]) => <button key={k} onClick={() => setDept(k)} className={`px-3 py-1.5 rounded font-bold border ${dept === k ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700'}`}>{t}</button>)}
        <button onClick={() => setGroups([...groups, { name: `NHÓM ${groups.length + 1}`, items: [] }])} className="px-3 py-1.5 rounded font-bold border bg-white">+ Thêm nhóm</button>
        <button onClick={save} className="ml-auto px-4 py-1.5 rounded font-bold bg-green-600 text-white">💾 Lưu mẫu phiếu</button>
      </div>
      {msg && <p className="text-sm font-semibold">{msg}</p>}
      <p className="text-xs text-gray-600">Mỗi nhóm là một dòng tiêu đề trên phiếu (ví dụ "NHÓM NVL 1"). Chọn NVL từ danh mục để số lượng đặt được tự cộng vào Kế hoạch mua; mặt hàng nhập tay (không chọn từ danh mục) chỉ hiện trên phiếu. {dept === 'ops' ? 'Với phiếu Vận hành, Quy cách hiện kèm ĐVT trong ngoặc, ví dụ "Chai (24 chai/thùng)".' : ''}</p>
      {groups.map((g, gi) => (
        <div key={gi} className="bg-white border rounded p-3 space-y-2">
          <div className="flex items-center gap-2">
            <input value={g.name} onChange={(e) => upd(gi, (x) => ({ ...x, name: e.target.value }))} className="border rounded px-2 py-1 font-bold flex-1" />
            <button onClick={() => setGroups(move(groups, gi, -1))} className="px-2 border rounded">▲</button>
            <button onClick={() => setGroups(move(groups, gi, 1))} className="px-2 border rounded">▼</button>
            <button onClick={() => window.confirm(`Xóa nhóm "${g.name}" và ${g.items.length} mặt hàng?`) && setGroups(groups.filter((_, a) => a !== gi))} className="px-2 border rounded text-red-600 font-bold">Xóa nhóm</button>
          </div>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-600"><th className="w-8">#</th><th>Tên hàng</th><th style={{ width: 200 }}>Quy cách</th><th style={{ width: 90 }}>ĐVT</th><th style={{ width: 110 }}>Liên kết NVL</th><th style={{ width: 120 }}></th></tr></thead>
            <tbody>
              {g.items.map((it, ii) => (
                <tr key={ii}>
                  <td>{ii + 1}</td>
                  <td><input value={it.name} onChange={(e) => upd(gi, (x) => ({ ...x, items: x.items.map((y, b) => (b === ii ? { ...y, name: e.target.value } : y)) }))} className={cell} /></td>
                  <td><input value={it.spec} onChange={(e) => upd(gi, (x) => ({ ...x, items: x.items.map((y, b) => (b === ii ? { ...y, spec: e.target.value } : y)) }))} className={cell} placeholder="vd: 24 chai/thùng" /></td>
                  <td><input value={it.unit} onChange={(e) => upd(gi, (x) => ({ ...x, items: x.items.map((y, b) => (b === ii ? { ...y, unit: e.target.value } : y)) }))} className={cell} /></td>
                  <td className="text-xs">{it.materialId ? <span className="text-green-700 font-bold">✔ {it.materialId}</span> : <span className="text-gray-400">nhập tay</span>}</td>
                  <td className="text-right whitespace-nowrap">
                    <button onClick={() => upd(gi, (x) => ({ ...x, items: move(x.items, ii, -1) }))} className="px-1.5 border rounded">▲</button>{' '}
                    <button onClick={() => upd(gi, (x) => ({ ...x, items: move(x.items, ii, 1) }))} className="px-1.5 border rounded">▼</button>{' '}
                    <button onClick={() => upd(gi, (x) => ({ ...x, items: x.items.filter((_, b) => b !== ii) }))} className="px-1.5 border rounded text-red-600 font-bold">✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <input value={q[gi] || ''} onChange={(e) => { setQ({ ...q, [gi]: e.target.value }); setPick({ ...pick, [gi]: true }); }} onFocus={() => setPick({ ...pick, [gi]: true })} placeholder="🔍 Gõ tên NVL để thêm vào nhóm…" className="border rounded px-2 py-1 w-80" />
            <button onClick={() => upd(gi, (x) => ({ ...x, items: [...x.items, { id: 0, materialId: '', name: '', spec: '', unit: '' }] }))} className="px-2 py-1 border rounded bg-white font-bold">+ Thêm dòng nhập tay</button>
          </div>
          {pick[gi] && (q[gi] || '').trim().length >= 1 && (
            <div className="border rounded max-h-56 overflow-auto bg-white shadow">
              {mats.filter((m) => `${m.name} ${m.group}`.toLowerCase().includes(q[gi].trim().toLowerCase())).slice(0, 40).map((m) => (
                <button key={m.materialId} onClick={() => { addMat(gi, m); setQ({ ...q, [gi]: '' }); setPick({ ...pick, [gi]: false }); }} className="block w-full text-left px-3 py-1.5 hover:bg-blue-50 text-sm">
                  <b>{m.name}</b> <span className="text-gray-500">· {m.unit} · {m.group}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ===== Tổng hợp theo ngày =====
function Summary({ branch, open }) {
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
        <span className="text-xs text-gray-600">Chỉ tính phiếu đã gửi / đã duyệt. Số lượng này tự hiện ở cột "Bếp/VH đặt" trong tab Kế hoạch mua.</span>
      </div>
      <div className="bg-white border rounded overflow-auto">
        <table className="w-full text-sm border-collapse">
          <thead className="bg-gray-100"><tr><th className="border px-2 py-1 text-left">Ngày</th><th className="border px-2 py-1 text-left">Phiếu</th><th className="border px-2 py-1 text-left">Tình trạng</th><th className="border px-2 py-1 text-left">Nhân viên đặt</th><th className="border px-2 py-1 text-left">Người duyệt</th><th className="border px-2 py-1 text-right">Số mặt hàng đặt</th></tr></thead>
          <tbody>
            {(data ? data.orders : []).map((o) => (
              <tr key={o.id} className="hover:bg-blue-50 cursor-pointer" onClick={() => open(o.dept, o.date)}>
                <td className="border px-2 py-1">{vn(o.date)}</td><td className="border px-2 py-1">{DEPT_TITLE[o.dept]}</td>
                <td className="border px-2 py-1"><b style={{ color: (STATUS[o.status] || STATUS.new)[1] }}>{(STATUS[o.status] || STATUS.new)[0]}</b></td>
                <td className="border px-2 py-1">{o.staff}</td><td className="border px-2 py-1">{o.approvedBy}</td><td className="border px-2 py-1 text-right">{o.items}</td>
              </tr>
            ))}
            {data && data.orders.length === 0 && <tr><td colSpan={6} className="p-4 text-center text-gray-500">Chưa có phiếu nào trong khoảng ngày này.</td></tr>}
          </tbody>
        </table>
      </div>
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
    </div>
  );
}

export default function DeptOrders() {
  const router = useRouter();
  const { branch } = router.query;
  const { user } = useAuth();
  const [branchInfo, setBranchInfo] = useState(null);
  const [tab, setTab] = useState('kitchen');
  const [date, setDate] = useState(todayVn());
  useEffect(() => { const t = router.query.tab; if (t && ['kitchen', 'ops', 'summary', 'setup'].includes(String(t))) setTab(String(t)); }, [router.query.tab]);
  useEffect(() => { if (branch) fetch(`/api/branches/${branch}`).then((r) => r.json()).then((d) => d.success && setBranchInfo(d.data)).catch(() => {}); }, [branch]);
  const openOrder = (dept, d) => { setDate(d); setTab(dept); if (typeof window !== 'undefined') window.history.replaceState(null, '', `?branch=${branch}&tab=${dept}`); };
  const titles = { kitchen: '📝 Phiếu đặt hàng Bếp', ops: '📝 Phiếu đặt hàng Vận hành', summary: '📋 Tổng hợp đặt hàng theo ngày', setup: '⚙️ Thiết lập mẫu phiếu đặt hàng' };
  return (
    <>
      <Head>
        <title>Đặt hàng Bếp / Vận hành</title>
        <link href="https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css" rel="stylesheet" />
        <style>{`@media print { .no-print, nav, header { display: none !important; } body { background: #fff !important; } .order-sheet { border: none !important; max-width: none !important; } input { border: none !important; background: transparent !important; } }`}</style>
      </Head>
      <div className="min-h-screen bg-gray-100 text-sm">
        <header className="px-6 py-3 text-center text-white" style={{ backgroundColor: '#1e3a8a' }}>
          <h1 className="text-lg font-bold tracking-wide">ĐẶT HÀNG BẾP / VẬN HÀNH</h1>
          <p className="text-xs opacity-80">Chi nhánh: {branchInfo?.branch_name || branch} · nhập tồn và số lượng đặt mỗi ngày, Trưởng bộ phận duyệt</p>
        </header>
        <BranchNav branch={branch} active="orders" branchName={branchInfo?.branch_name} />
        <div className="p-4 space-y-2" style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 className="no-print font-bold text-base text-gray-800">{titles[tab]}</h2>
          {!branch ? <p>Chưa chọn chi nhánh.</p> : (tab === 'kitchen' || tab === 'ops') ? (
            <OrderForm key={tab} branch={branch} branchName={branchInfo?.branch_name || branch} dept={tab} user={user} date={date} goDate={setDate} />
          ) : tab === 'summary' ? <Summary branch={branch} open={openOrder} /> : <Setup branch={branch} user={user} />}
        </div>
      </div>
    </>
  );
}
