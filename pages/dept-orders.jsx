import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import BranchNav from '../components/BranchNav';

const DEPT_TITLE = { kitchen: 'ĐƠN ĐẶT HÀNG BẾP', ops: 'ĐƠN ĐẶT HÀNG VẬN HÀNH' };
const STATUS = { new: ['Chưa lập phiếu', '#6b7280'], saved: ['Đã lưu', '#16a34a'] };
const CYCLE_LABEL = { day: 'Hàng ngày', week: 'Hàng tuần', month: 'Hàng tháng' };
const CYCLE_COLOR = { day: '#16a34a', week: '#2563eb', month: '#b45309' };
const todayVn = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const vn = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const num = (n) => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const call = async (url, opts) => { const r = await fetch(url, opts); return r.json(); };
const jsonOpts = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// ===== Phiếu đặt hàng (đúng mẫu giấy: STT - Tên hàng - [Quy cách] - ĐVT - Số lượng tồn - Số lượng đặt) =====
// Phiếu liệt kê sẵn tất cả NVL theo nhóm hàng CUKCUK. Chỉ các mã có số lượng đặt mới được lưu.
function OrderForm({ branch, branchName, dept, goDate, date }) {
  const [order, setOrder] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [q, setQ] = useState('');
  const [onlyOrdered, setOnlyOrdered] = useState(false);
  const [cycleF, setCycleF] = useState('');
  const load = useCallback(() => {
    setOrder(null); setDirty(false); setMsg('');
    call(`/api/dept-orders/${branch}/${dept}/${date}`).then((j) => (j.success ? setOrder(j.data) : setMsg(j.message))).catch((e) => setMsg(e.message));
  }, [branch, dept, date]);
  useEffect(() => { if (branch) load(); }, [load, branch]);

  const setVal = (gi, ii, key, v) => { setDirty(true); setOrder((o) => ({ ...o, groups: o.groups.map((g, a) => (a !== gi ? g : { ...g, items: g.items.map((it, b) => (b !== ii ? it : { ...it, [key]: v })) })) })); };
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
    const lines = order.groups.flatMap((g) => g.items.filter((it) => Number(it.orderQty) > 0).map((it) => ({ materialId: it.materialId, name: it.name, spec: it.spec, unit: it.unit, group: g.name, stockQty: it.stockQty, orderQty: it.orderQty })));
    const j = await call(`/api/dept-orders/${branch}/${dept}/${date}`, jsonOpts('PUT', { lines, note: order.note }));
    setBusy(false);
    if (j.success) { setOrder(j.data); setDirty(false); setMsg('✅ ' + j.message); } else setMsg('❌ ' + j.message);
  };
  if (!order) return <p className="p-4 text-gray-600">{msg || 'Đang tải danh mục NVL…'}</p>;
  const st = STATUS[order.status] || STATUS.new;
  const total = order.groups.reduce((a, g) => a + g.items.filter((it) => Number(it.orderQty) > 0).length, 0);
  const withSpec = dept === 'kitchen';
  const needle = q.trim().toLowerCase();
  const show = (it) => (!needle || it.name.toLowerCase().includes(needle)) && (!onlyOrdered || Number(it.orderQty) > 0) && (!cycleF || it.cycle === cycleF);

  return (
    <div className="space-y-2">
      <div className="no-print bg-white border rounded px-3 py-2 flex flex-wrap items-center gap-2">
        <button onClick={() => goDate(addDays(date, -1))} className="px-2 py-1 border rounded font-bold">◀</button>
        <input type="date" value={date} onChange={(e) => e.target.value && goDate(e.target.value)} className="border rounded px-2 py-1" />
        <button onClick={() => goDate(addDays(date, 1))} className="px-2 py-1 border rounded font-bold">▶</button>
        <button onClick={() => goDate(todayVn())} className="px-2 py-1 border rounded font-bold">Hôm nay</button>
        <span className="px-2 py-1 rounded font-bold text-white text-xs" style={{ background: st[1] }}>{st[0]}</span>
        <span className="text-xs text-gray-600"><b>{total}</b> mặt hàng đã đặt</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Tìm tên hàng…" className="border rounded px-2 py-1 w-56" />
        <select value={cycleF} onChange={(e) => setCycleF(e.target.value)} className="border rounded px-2 py-1 text-xs" title="Lọc theo chu kỳ đặt hàng">
          <option value="">Chu kỳ: Tất cả</option><option value="day">Hàng ngày</option><option value="week">Hàng tuần</option><option value="month">Hàng tháng</option>
        </select>
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={onlyOrdered} onChange={(e) => setOnlyOrdered(e.target.checked)} /> Chỉ hiện mã đã đặt</label>
        <div className="ml-auto flex flex-wrap gap-2">
          <button disabled={busy} onClick={save} className="px-4 py-1.5 rounded font-bold bg-green-600 text-white disabled:opacity-50">{busy ? '⏳ Đang lưu…' : '💾 Lưu phiếu đặt hàng'}</button>
          <button onClick={() => window.print()} className="px-3 py-1.5 rounded font-bold border bg-white">🖨 In phiếu</button>
        </div>
      </div>
      {msg && <p className="no-print text-sm font-semibold">{msg}</p>}
      {dirty && <p className="no-print text-xs text-orange-600 font-bold">Có thay đổi chưa lưu — bấm "Lưu phiếu đặt hàng". Chỉ các mã có số lượng đặt mới được lưu và cộng vào báo cáo.</p>}
      {order.groups.length === 0 && <p className="no-print bg-yellow-50 border border-yellow-300 rounded p-3 text-sm">Chưa có NVL / hàng hóa nào thuộc phiếu này trong chi nhánh. Hãy đồng bộ CUKCUK (có báo cáo tồn kho) để có danh mục.</p>}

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
            </tr>
          </thead>
          <tbody>
            {order.groups.map((g, gi) => {
              const rows = g.items.map((it, ii) => ({ it, ii })).filter(({ it }) => show(it));
              if (rows.length === 0) return null;
              const gOrdered = g.items.some((it) => Number(it.orderQty) > 0);
              return (
                <React.Fragment key={gi}>
                  <tr className={gOrdered ? '' : 'print-hide'}><td colSpan={withSpec ? 8 : 7} className="border border-black text-center font-bold py-0.5 bg-gray-50">{g.name.toUpperCase()}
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
                    </tr>
                  ))}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
        <div className="mt-2 text-sm" style={{ fontFamily: 'Times New Roman, serif' }}>
          <span className="no-print">Ghi chú: </span>
          <input value={order.note || ''} onChange={(e) => { setDirty(true); setOrder({ ...order, note: e.target.value }); }} placeholder="Ghi chú thêm (nếu có)" className="border-b w-4/5 outline-none px-1" />
        </div>
        <div className="flex justify-between mt-6 text-sm px-6 text-center" style={{ fontFamily: 'Times New Roman, serif' }}>
          <div><div className="font-bold">Nhân viên đặt hàng</div><div className="mt-10">{order.staffName || ''}</div></div>
          <div><div className="font-bold">Trưởng bộ phận</div><div className="mt-10"></div></div>
        </div>
      </div>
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
        <span className="text-xs text-gray-600">Số lượng này tự hiện ở cột "Bếp/VH đặt" trong tab Kế hoạch mua, Sổ theo dõi đơn đặt hàng và Theo dõi giao hàng Bếp.</span>
      </div>
      <div className="bg-white border rounded overflow-auto">
        <table className="w-full text-sm border-collapse">
          <thead className="bg-gray-100"><tr><th className="border px-2 py-1 text-left">Ngày</th><th className="border px-2 py-1 text-left">Phiếu</th><th className="border px-2 py-1 text-left">Tình trạng</th><th className="border px-2 py-1 text-left">Nhân viên đặt</th><th className="border px-2 py-1 text-right">Số mặt hàng đặt</th></tr></thead>
          <tbody>
            {(data ? data.orders : []).map((o) => (
              <tr key={o.id} className="hover:bg-blue-50 cursor-pointer" onClick={() => open(o.dept, o.date)}>
                <td className="border px-2 py-1">{vn(o.date)}</td><td className="border px-2 py-1">{DEPT_TITLE[o.dept]}</td>
                <td className="border px-2 py-1"><b style={{ color: (STATUS[o.status] || STATUS.new)[1] }}>{(STATUS[o.status] || STATUS.new)[0]}</b></td>
                <td className="border px-2 py-1">{o.staff}</td><td className="border px-2 py-1 text-right">{o.items}</td>
              </tr>
            ))}
            {data && data.orders.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-gray-500">Chưa có phiếu nào trong khoảng ngày này.</td></tr>}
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
  const [branchInfo, setBranchInfo] = useState(null);
  const [tab, setTab] = useState('kitchen');
  const [date, setDate] = useState(todayVn());
  useEffect(() => { const t = router.query.tab; if (t && ['kitchen', 'ops', 'summary'].includes(String(t))) setTab(String(t)); }, [router.query.tab]);
  useEffect(() => { if (branch) fetch(`/api/branches/${branch}`).then((r) => r.json()).then((d) => d.success && setBranchInfo(d.data)).catch(() => {}); }, [branch]);
  const openOrder = (dept, d) => { setDate(d); setTab(dept); if (typeof window !== 'undefined') window.history.replaceState(null, '', `?branch=${branch}&tab=${dept}`); };
  const titles = { kitchen: '📝 Phiếu đặt hàng Bếp', ops: '📝 Phiếu đặt hàng Vận hành', summary: '📋 Tổng hợp đặt hàng theo ngày' };
  return (
    <>
      <Head>
        <title>Đặt hàng Bếp / Vận hành</title>
        <link href="https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css" rel="stylesheet" />
        <style>{`@media print { .no-print, nav, header, .print-hide { display: none !important; } body { background: #fff !important; } .order-sheet { border: none !important; max-width: none !important; } input { border: none !important; background: transparent !important; } select.cycle-sel { appearance: none; -webkit-appearance: none; border: none !important; } }`}</style>
      </Head>
      <div className="min-h-screen bg-gray-100 text-sm">
        <header className="px-6 py-3 text-center text-white" style={{ backgroundColor: '#1e3a8a' }}>
          <h1 className="text-lg font-bold tracking-wide">ĐẶT HÀNG BẾP / VẬN HÀNH</h1>
          <p className="text-xs opacity-80">Chi nhánh: {branchInfo?.branch_name || branch} · nhập tồn và số lượng đặt mỗi ngày</p>
        </header>
        <BranchNav branch={branch} active="orders" branchName={branchInfo?.branch_name} />
        <div className="p-4 space-y-2" style={{ maxWidth: 1200, margin: '0 auto' }}>
          <h2 className="no-print font-bold text-base text-gray-800">{titles[tab]}</h2>
          {!branch ? <p>Chưa chọn chi nhánh.</p> : (tab === 'kitchen' || tab === 'ops') ? (
            <OrderForm key={tab} branch={branch} branchName={branchInfo?.branch_name || branch} dept={tab} date={date} goDate={setDate} />
          ) : tab === 'summary' ? <Summary branch={branch} open={openOrder} /> : null}
        </div>
      </div>
    </>
  );
}
