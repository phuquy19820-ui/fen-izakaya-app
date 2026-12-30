import React, { useState, useEffect, useCallback, useRef } from 'react';

const num = (n) => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 0 });
const tr = (n) => `${((Number(n) || 0) / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} tr`;
const COLORS = ['#c0443c', '#d98e3a', '#e6c34a', '#7fc97f', '#6bb0c0', '#648ae6', '#8a6fe8', '#b866c9', '#9e9e9e', '#e38a80', '#94bb83', '#8fa8fa', '#f0d28a', '#c0443c', '#d98e3a'];
const STATUS = { 'Cắt': ['✂ Cắt', '#b91c1c', '#fee2e2'], 'Cân nhắc': ['⚠ Cân nhắc', '#b45309', '#fef3c7'], 'Theo dõi': ['👁 Theo dõi', '#1d4ed8', '#dbeafe'], 'Mới': ['★ Mới', '#7c3aed', '#ede9fe'], 'Giữ': ['✔ Giữ', '#15803d', '#dcfce7'] };
const tierOf = (a) => (a >= 100 ? 'Rất nhanh' : a >= 50 ? 'Nhanh' : a >= 20 ? 'Trung bình' : a >= 8 ? 'Chậm' : 'Rất chậm');
// Quy tắc đánh giá theo báo cáo mẫu. q = số bán các tháng gần nhất (cũ -> mới), avg = trung bình tháng
function statusOf(q, avg) {
  const c = q[q.length - 1] || 0;
  const a = q.length >= 3 ? q[q.length - 3] : q[0] || 0;
  if (q.length >= 3 && q[0] === 0 && q[1] === 0) return 'Mới';
  if (avg < 8) return 'Cắt';
  if (avg < 15) return c >= 10 && c >= a * 1.5 ? 'Theo dõi' : 'Cân nhắc';
  if (c === 0) return 'Cân nhắc';
  if (avg < 30 && c <= a * 0.5) return 'Cân nhắc';
  return 'Giữ';
}

function useChartJs() {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (window.Chart) { setOk(true); return; }
    let s = document.getElementById('chartjs-cdn');
    if (!s) { s = document.createElement('script'); s.id = 'chartjs-cdn'; s.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js'; document.head.appendChild(s); }
    s.addEventListener('load', () => setOk(true));
  }, []);
  return ok;
}

function Chart({ ready, config, height }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ready || !ref.current) return undefined;
    const c = new window.Chart(ref.current, config);
    return () => c.destroy();
  });
  return <div style={{ position: 'relative', height }}><canvas ref={ref} /></div>;
}

export default function MenuAnalysis({ branch, to }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('Món ăn');
  const [view, setView] = useState('all');
  const [onlyMenu, setOnlyMenu] = useState(true); // chỉ tính món có trong menu mới (như báo cáo mẫu)
  const [by, setBy] = useState(''); // gom theo: 'new' = nhóm Menu mới, 'old' = nhóm đang có
  const [sort, setSort] = useState(['avg', -1]);
  const chartReady = useChartJs();
  const load = useCallback(() => {
    if (!branch) return;
    fetch(`/api/sales/menu-analysis/${branch}?to=${to || ''}`).then((r) => r.json()).then((j) => (j.success ? (setData(j.data), setError('')) : setError(j.message))).catch((e) => setError(e.message));
  }, [branch, to]);
  useEffect(() => { load(); }, [load]);
  if (error) return <p className="bg-white border rounded p-4 text-red-600">❌ {error}</p>;
  if (!data) return <p className="p-4 text-gray-600">Đang tải…</p>;
  const recent = data.recent || [];
  const label = (m) => `T${Number(m.slice(5))}`;
  // chi nhánh có món khớp menu mới thì mặc định gom theo menu mới
  const mode = by || (data.dishes.filter((d) => d.newGroup).length >= 20 ? 'new' : 'old');
  const keyOf = (d) => (mode === 'new' ? d.newGroup || 'Chưa xếp (menu mới)' : d.group);
  // Theo menu mới: các mã là biến thể của cùng một món (nửa / nguyên con, loại sốt…) được gộp thành một dòng
  let source = data.dishes;
  if (mode === 'new') {
    const merged = new Map();
    [...data.dishes].sort((a, b) => b.rq - a.rq).forEach((d) => {
      const k = d.menuName ? `${d.menuName}|${d.newGroup}` : d.code;
      const x = merged.get(k);
      if (!x) { merged.set(k, { ...d, name: d.menuName || d.name, m: { ...d.m }, codes: [d.code], names: [d.name] }); return; }
      Object.entries(d.m).forEach(([ym, v]) => { x.m[ym] = (x.m[ym] || 0) + v; });
      x.total += d.total; x.rq += d.rq; x.rr += d.rr; x.price = x.rr / x.rq; x.codes.push(d.code); x.names.push(d.name);
    });
    source = Array.from(merged.values());
  }
  const dishes = source.filter((d) => (kind === 'all' || d.kind === kind) && d.group !== 'Không tính' && d.newGroup !== 'Không tính' && (mode !== 'new' || !onlyMenu || d.newGroup)).map((d) => {
    const q = recent.map((m) => d.m[m] || 0);
    const qm = q.reduce((x, y) => x + y, 0) / (q.length || 1);
    return { ...d, q, qm, avg: qm, rm: qm * d.price, tier: tierOf(qm), verdict: statusOf(q, qm) };
  });
  const totalRm = dishes.reduce((s, d) => s + d.rm, 0);
  const cut = dishes.filter((d) => d.verdict === 'Cắt').length;
  const warn = dishes.filter((d) => d.verdict === 'Cân nhắc').length;
  const map = new Map();
  dishes.forEach((d) => { const k = keyOf(d); const g = map.get(k) || { name: k, n: 0, qm: 0, rm: 0, cut: 0, warn: 0 }; g.n += 1; g.qm += d.qm; g.rm += d.rm; if (d.verdict === 'Cắt') g.cut += 1; if (d.verdict === 'Cân nhắc') g.warn += 1; map.set(k, g); });
  const groups = Array.from(map.values()).sort((a, b) => b.rm - a.rm);
  // nút nhóm theo đúng thứ tự trên menu mới
  const order = (g) => { const i = data.newGroups.indexOf(g.name); return i < 0 ? 999 : i; };
  const buttons = mode === 'new' ? [...groups].sort((a, b) => order(a) - order(b)) : groups;
  const byQty = [...groups].sort((a, b) => b.qm - a.qm);
  const color = (name) => COLORS[groups.findIndex((g) => g.name === name) % COLORS.length];
  const allGroups = Array.from(new Set(data.dishes.map((d) => d.group).concat('Không tính'))).sort((a, b) => a.localeCompare(b, 'vi'));
  const current = view === 'all' || view === 'cut' || map.has(view) ? view : 'all';
  const inView = current === 'all' ? [] : dishes.filter((d) => (current === 'cut' ? d.verdict === 'Cắt' || d.verdict === 'Cân nhắc' : keyOf(d) === current));
  const val = (d, k) => (k === 'name' ? d.name : k.startsWith('q') && k !== 'qm' ? d.q[Number(k.slice(1))] : d[k]);
  const list = [...inView].sort((x, y) => { const a = val(x, sort[0]); const b = val(y, sort[0]); return (typeof a === 'string' ? a.localeCompare(b, 'vi') : a - b) * sort[1]; });
  const bars = [...inView].sort((a, b) => b.qm - a.qm);
  const barColor = (d) => (d.verdict === 'Cắt' ? '#a32630' : d.verdict === 'Cân nhắc' ? '#d98e3a' : '#4cb779');
  const top = bars.slice(0, 8);
  const columns = [['name', 'Món'], ['price', 'Giá (K)'], ...recent.map((m, i) => [`q${i}`, label(m)]), ['qm', 'TB/tháng'], ['tier', 'Mức'], ['rm', 'DT ước tính/tháng'], ['total', `Tổng SL ${data.months.length}T`], ['verdict', 'Trạng thái']];
  const newNames = Array.from(new Set(data.newGroups.concat(data.dishes.map((d) => d.newGroup).filter(Boolean), 'Không tính')));
  const setGroup = async (d, group, type) => {
    for (const code of d.codes || [d.code]) { // dòng gộp: đổi nhóm cho tất cả các mã
      const j = await (await fetch(`/api/sales/menu-group/${branch}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, group, type }) })).json();
      if (!j.success) { window.alert('❌ ' + j.message); break; }
    }
    load();
  };
  const pickGroup = (d, v, type) => {
    if (v === '__new') { const name = window.prompt(`Tên nhóm mới cho món "${d.name}":`); if (name && name.trim()) setGroup(d, name.trim(), type); } else setGroup(d, v, type);
  };
  const card = (label, value, cls) => <div className="bg-white border rounded-lg px-3 py-2"><p className="text-gray-500">{label}</p><p className={`text-2xl font-bold ${cls || ''}`}>{value}</p></div>;
  const pill = (key, label) => <button key={key} onClick={() => setView(key)} className={`px-3 py-1.5 rounded-full border font-bold ${current === key ? 'bg-red-600 text-white border-red-600' : 'bg-white text-gray-700 hover:bg-gray-50'}`}>{label}</button>;

  return (
    <div className="space-y-2">
      <div className="bg-white border rounded px-3 py-2 flex flex-wrap items-center gap-2">
        <select value={kind} onChange={(e) => { setKind(e.target.value); setView('all'); }} className="border rounded px-2 py-1 font-bold"><option value="Món ăn">Món ăn</option><option value="Đồ uống">Đồ uống</option><option value="all">Tất cả</option></select>
        <select value={mode} onChange={(e) => { setBy(e.target.value); setView('all'); }} className="border rounded px-2 py-1 font-bold"><option value="new">Gom theo: Nhóm Menu mới</option><option value="old">Gom theo: Nhóm đang có</option></select>
        {mode === 'new' && <label className="flex items-center gap-1 font-bold"><input type="checkbox" checked={onlyMenu} onChange={(e) => { setOnlyMenu(e.target.checked); setView('all'); }} /> Chỉ món trong menu mới</label>}
        <span className="text-gray-600"><b className="text-red-700">Cắt:</b> TB dưới 8 phần/tháng · <b className="text-orange-600">Cân nhắc:</b> 8–15 phần, tháng cuối không bán, hoặc dưới 30 phần và giảm quá nửa · <b className="text-blue-700">Theo dõi:</b> 8–15 phần nhưng đang tăng mạnh · <b>Mới:</b> chỉ bán ở tháng cuối</span>
      </div>
      <p className="text-gray-500">Tốc độ bán = trung bình {recent.map(label).join(', ') || '—'}. Tổng SL tính {data.months.length} tháng có dữ liệu. Chỉ gồm món còn bán trong kỳ này; “Đến ngày” ở trên quyết định tháng cuối.</p>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
        {card('Số món menu', num(dishes.length))}{card('Món nên CẮT', num(cut), 'text-red-600')}{card('Món CÂN NHẮC', num(warn), 'text-orange-600')}
        {card('DT ước tính/tháng', tr(totalRm), 'text-blue-700')}{card('Menu sau khi cắt', `${num(dishes.length - cut)} món`)}{card('Menu nếu cắt cả cân nhắc', `${num(dishes.length - cut - warn)} món`)}
      </div>
      <div className="flex flex-wrap gap-1.5">{pill('all', 'Tổng quan')}{buttons.map((g) => pill(g.name, g.name))}{pill('cut', `Món nên cắt (${cut + warn})`)}</div>

      {current === 'all' && (
        <>
          <div className="grid lg:grid-cols-2 gap-2">
            <div className="bg-white border rounded-lg p-3">
              <p className="font-bold mb-2">Tổng SL/tháng theo nhóm</p>
              <Chart ready={chartReady} height={Math.max(260, byQty.length * 24)} config={{ type: 'bar', data: { labels: byQty.map((g) => g.name), datasets: [{ data: byQty.map((g) => Math.round(g.qm)), backgroundColor: '#c0443c' }] }, options: { indexAxis: 'y', maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } } } }} />
            </div>
            <div className="bg-white border rounded-lg p-3">
              <p className="font-bold mb-2">Tỷ trọng DT ước tính theo nhóm</p>
              <Chart ready={chartReady} height={Math.max(300, byQty.length * 24)} config={{ type: 'doughnut', data: { labels: groups.map((g) => g.name), datasets: [{ data: groups.map((g) => Math.round(g.rm)), backgroundColor: groups.map((g) => color(g.name)) }] }, options: { maintainAspectRatio: false, animation: false, plugins: { legend: { position: 'right' } } } }} />
            </div>
          </div>
          <div className="bg-white border rounded-lg overflow-auto">
            <table className="w-full border-collapse">
              <thead className="bg-gray-100"><tr>{['Nhóm', 'Số món', 'SL/tháng', 'DT/tháng', '% DT', 'Món cắt', 'Cân nhắc'].map((h, i) => <th key={h} className={`border px-2 py-1 ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={g.name} className="hover:bg-blue-50 cursor-pointer" onClick={() => setView(g.name)}>
                    <td className="border px-2 py-1 font-medium">{g.name}</td><td className="border px-2 py-1 text-right">{g.n}</td><td className="border px-2 py-1 text-right">{num(g.qm)}</td><td className="border px-2 py-1 text-right">{tr(g.rm)}</td>
                    <td className="border px-2 py-1 text-right">{totalRm ? ((g.rm / totalRm) * 100).toFixed(1) : '0'}%</td><td className="border px-2 py-1 text-right text-red-600 font-bold">{g.cut}</td><td className="border px-2 py-1 text-right text-orange-600">{g.warn}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {current !== 'all' && (
        <>
        {current !== 'cut' && list.length > 0 && (
          <div className="grid lg:grid-cols-2 gap-2">
            <div className="bg-white border rounded-lg p-3">
              <p className="font-bold mb-2">TB SL/tháng từng món</p>
              <Chart ready={chartReady} height={Math.max(260, bars.length * 22)} config={{ type: 'bar', data: { labels: bars.map((d) => d.name), datasets: [{ data: bars.map((d) => Math.round(d.qm * 10) / 10), backgroundColor: bars.map(barColor) }] }, options: { indexAxis: 'y', maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } } } }} />
            </div>
            <div className="bg-white border rounded-lg p-3">
              <p className="font-bold mb-2">Xu hướng {recent.map(label).join(' → ')} (8 món bán nhiều nhất)</p>
              <Chart ready={chartReady} height={380} config={{ type: 'line', data: { labels: recent.map(label), datasets: top.map((d, k) => ({ label: d.name, data: d.q, borderColor: COLORS[k], backgroundColor: COLORS[k] })) }, options: { maintainAspectRatio: false, animation: false, plugins: { legend: { position: 'bottom' } } } }} />
            </div>
          </div>
        )}
        <div className="bg-white border rounded-lg overflow-auto">
          <table className="w-full border-collapse">
            <thead className="bg-gray-100"><tr>
              {columns.map(([k, h]) => <th key={k} onClick={() => setSort([k, sort[0] === k ? -sort[1] : k === 'name' ? 1 : -1])} className="border px-2 py-1 text-left cursor-pointer whitespace-nowrap">{h}{sort[0] === k ? (sort[1] > 0 ? ' ▲' : ' ▼') : ''}</th>)}
              <th className="border px-2 py-1 text-left">Nhóm đang có</th><th className="border px-2 py-1 text-left">Nhóm Menu mới</th>
            </tr></thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.code}>
                  <td className="border px-2 py-1 font-medium" title={d.names ? d.names.join(' + ') : d.code}>{d.name}{d.codes && d.codes.length > 1 && <span className="ml-1 text-xs text-blue-700">(gộp {d.codes.length} mã)</span>}</td>
                  <td className="border px-2 py-1 text-right">{num(d.price / 1000)}</td>
                  {d.q.map((v, i) => <td key={recent[i]} className="border px-2 py-1 text-right">{num(v)}</td>)}
                  <td className="border px-2 py-1 text-right font-bold">{d.qm.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}</td>
                  <td className="border px-2 py-1 whitespace-nowrap">{d.tier}</td>
                  <td className="border px-2 py-1 text-right">{tr(d.rm)}</td>
                  <td className="border px-2 py-1 text-right">{num(d.total)}</td>
                  <td className="border px-2 py-1 whitespace-nowrap"><span className="px-2 py-0.5 rounded-full font-bold" style={{ color: STATUS[d.verdict][1], background: STATUS[d.verdict][2] }}>{STATUS[d.verdict][0]}</span></td>
                  <td className="border px-2 py-1">
                    <select value={d.group} onChange={(e) => pickGroup(d, e.target.value, 'old')} className={`border rounded px-1 py-0.5 ${d.custom ? 'bg-yellow-50' : ''}`}>
                      {d.custom && <option value="">↺ Về nhóm tự động</option>}
                      {allGroups.map((g) => <option key={g} value={g}>{g}</option>)}
                      <option value="__new">+ Nhóm mới…</option>
                    </select>
                  </td>
                  <td className="border px-2 py-1">
                    <select value={d.newGroup} onChange={(e) => pickGroup(d, e.target.value, 'new')} className={`border rounded px-1 py-0.5 ${d.newCustom ? 'bg-yellow-50' : ''}`}>
                      {d.newCustom ? <option value="">↺ Về nhóm tự động</option> : !d.newGroup && <option value="">— chưa xếp —</option>}
                      {newNames.map((g) => <option key={g} value={g}>{g}</option>)}
                      <option value="__new">+ Nhóm mới…</option>
                    </select>
                  </td>
                </tr>
              ))}
              {list.length === 0 && <tr><td colSpan={columns.length + 2} className="p-4 text-center text-gray-500">Không có món nào.</td></tr>}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
