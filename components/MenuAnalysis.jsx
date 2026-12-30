import React, { useState, useEffect, useCallback, useRef } from 'react';

const num = (n) => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 0 });
const tr = (n) => `${((Number(n) || 0) / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} tr`;
const COLORS = ['#c0443c', '#d98e3a', '#e6c34a', '#7fc97f', '#6bb0c0', '#648ae6', '#8a6fe8', '#b866c9', '#9e9e9e', '#e38a80', '#94bb83', '#8fa8fa', '#f0d28a', '#c0443c', '#d98e3a'];
const DEFAULT_RULE = { cutQty: 5, cutRev: 1, warnQty: 10, warnRev: 2 }; // SL/tháng, triệu đồng/tháng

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

export default function MenuAnalysis({ branch, from, to }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('Món ăn');
  const [view, setView] = useState('all');
  const [by, setBy] = useState(''); // gom theo: 'new' = nhóm Menu mới, 'old' = nhóm đang có
  const [rule, setRule] = useState(DEFAULT_RULE);
  const chartReady = useChartJs();
  const load = useCallback(() => {
    if (!branch) return;
    fetch(`/api/sales/menu-analysis/${branch}?from=${from || ''}&to=${to || ''}`).then((r) => r.json()).then((j) => (j.success ? (setData(j.data), setError('')) : setError(j.message))).catch((e) => setError(e.message));
  }, [branch, from, to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { try { const r = JSON.parse(localStorage.getItem(`menuRule:${branch}`) || 'null'); setRule(r || DEFAULT_RULE); } catch (e) { /* bỏ qua */ } }, [branch]);
  const changeRule = (k, v) => { const next = { ...rule, [k]: v === '' ? '' : Number(v) }; setRule(next); try { localStorage.setItem(`menuRule:${branch}`, JSON.stringify(next)); } catch (e) { /* bỏ qua */ } };

  if (error) return <p className="bg-white border rounded p-4 text-red-600">❌ {error}</p>;
  if (!data) return <p className="p-4 text-gray-600">Đang tải…</p>;
  const months = Math.max(1, data.days) / 30.4;
  // chi nhánh có món khớp menu mới thì mặc định gom theo menu mới
  const mode = by || (data.dishes.filter((d) => d.newGroup).length >= 20 ? 'new' : 'old');
  const keyOf = (d) => (mode === 'new' ? d.newGroup || 'Chưa xếp (menu mới)' : d.group);
  const dishes = data.dishes.filter((d) => (kind === 'all' || d.kind === kind) && d.qty > 0 && d.group !== 'Không tính' && d.newGroup !== 'Không tính').map((d) => {
    const qm = d.qty / months; const rm = d.revenue / months;
    const verdict = qm < rule.cutQty && rm < rule.cutRev * 1e6 ? 'cut' : qm < rule.warnQty && rm < rule.warnRev * 1e6 ? 'warn' : '';
    return { ...d, qm, rm, verdict };
  });
  const totalRm = dishes.reduce((s, d) => s + d.rm, 0);
  const cut = dishes.filter((d) => d.verdict === 'cut').length;
  const warn = dishes.filter((d) => d.verdict === 'warn').length;
  const map = new Map();
  dishes.forEach((d) => { const k = keyOf(d); const g = map.get(k) || { name: k, n: 0, qm: 0, rm: 0, cut: 0, warn: 0 }; g.n += 1; g.qm += d.qm; g.rm += d.rm; if (d.verdict === 'cut') g.cut += 1; if (d.verdict === 'warn') g.warn += 1; map.set(k, g); });
  const groups = Array.from(map.values()).sort((a, b) => b.rm - a.rm);
  const byQty = [...groups].sort((a, b) => b.qm - a.qm);
  const color = (name) => COLORS[groups.findIndex((g) => g.name === name) % COLORS.length];
  const allGroups = Array.from(new Set(data.dishes.map((d) => d.group).concat('Không tính'))).sort((a, b) => a.localeCompare(b, 'vi'));
  const current = view === 'all' || view === 'cut' || map.has(view) ? view : 'all';
  const list = current === 'all' ? [] : dishes.filter((d) => (current === 'cut' ? d.verdict : keyOf(d) === current)).sort((a, b) => (current === 'cut' ? (a.verdict === b.verdict ? a.rm - b.rm : a.verdict === 'cut' ? -1 : 1) : b.rm - a.rm));
  const newNames = Array.from(new Set(data.newGroups.concat(data.dishes.map((d) => d.newGroup).filter(Boolean), 'Không tính')));
  const setGroup = async (d, group, type) => {
    const j = await (await fetch(`/api/sales/menu-group/${branch}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: d.code, group, type }) })).json();
    if (j.success) load(); else window.alert('❌ ' + j.message);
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
        <span className="font-bold text-red-700">Nên CẮT khi bán dưới</span>
        <input type="number" min="0" value={rule.cutQty} onChange={(e) => changeRule('cutQty', e.target.value)} className="border rounded px-1 py-1 w-16 text-right" /> phần/tháng và dưới
        <input type="number" min="0" step="0.5" value={rule.cutRev} onChange={(e) => changeRule('cutRev', e.target.value)} className="border rounded px-1 py-1 w-16 text-right" /> tr/tháng
        <span className="font-bold text-orange-600 ml-2">CÂN NHẮC khi dưới</span>
        <input type="number" min="0" value={rule.warnQty} onChange={(e) => changeRule('warnQty', e.target.value)} className="border rounded px-1 py-1 w-16 text-right" /> phần và dưới
        <input type="number" min="0" step="0.5" value={rule.warnRev} onChange={(e) => changeRule('warnRev', e.target.value)} className="border rounded px-1 py-1 w-16 text-right" /> tr
      </div>
      <p className="text-gray-500">Số liệu {data.days} ngày ({data.from ? data.from.split('-').reverse().join('/') : '—'} – {data.to ? data.to.split('-').reverse().join('/') : '—'}), quy về trung bình 1 tháng. Chỉ tính món có bán trong khoảng này.</p>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
        {card('Số món menu', num(dishes.length))}{card('Món nên CẮT', num(cut), 'text-red-600')}{card('Món CÂN NHẮC', num(warn), 'text-orange-600')}
        {card('DT ước tính/tháng', tr(totalRm), 'text-blue-700')}{card('Menu sau khi cắt', `${num(dishes.length - cut)} món`)}{card('Menu nếu cắt cả cân nhắc', `${num(dishes.length - cut - warn)} món`)}
      </div>
      <div className="flex flex-wrap gap-1.5">{pill('all', 'Tổng quan')}{groups.map((g) => pill(g.name, g.name))}{pill('cut', `Món nên cắt (${cut + warn})`)}</div>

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
        <div className="bg-white border rounded-lg overflow-auto">
          <table className="w-full border-collapse">
            <thead className="bg-gray-100"><tr>{['Mã món', 'Tên món', 'SL/tháng', 'DT/tháng', 'Đánh giá', 'Nhóm đang có', 'Nhóm Menu mới'].map((h) => <th key={h} className="border px-2 py-1 text-left">{h}</th>)}</tr></thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.code}>
                  <td className="border px-2 py-1 font-mono text-blue-700">{d.code}</td><td className="border px-2 py-1 font-medium">{d.name}</td>
                  <td className="border px-2 py-1 text-right">{d.qm.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}</td><td className="border px-2 py-1 text-right">{tr(d.rm)}</td>
                  <td className="border px-2 py-1 font-bold">{d.verdict === 'cut' ? <span className="text-red-600">✂ Nên cắt</span> : d.verdict === 'warn' ? <span className="text-orange-600">⚠ Cân nhắc</span> : <span className="text-green-700">✔ Giữ</span>}</td>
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
              {list.length === 0 && <tr><td colSpan={7} className="p-4 text-center text-gray-500">Không có món nào.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
