import React, { useState, useEffect } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import SearchSelect from '../components/SearchSelect';
import BranchNav from '../components/BranchNav';
import NewDishModal from '../components/NewDishModal';
import NewMaterialModal from '../components/NewMaterialModal';
import { EXT_LATEST } from '../components/version';

const verNum = (v) => String(v || '0').split('.').map((x) => Number(x) || 0).reduce((a, x, k) => a + x / Math.pow(1000, k), 0);
// bản cũ (app-bridge báo 1.2.0 hoặc không báo) coi như cần cập nhật
const extOutdated = (v) => !v || v === '1.2.0' || verNum(v) < verNum(EXT_LATEST);

export default function SyncCukcuk() {
  const router = useRouter();
  const { branch } = router.query;

  const [currentBranch, setCurrentBranch] = useState(null);
  const [loading, setLoading] = useState(true);
  const [bomUploading, setBomUploading] = useState(false);
  const [bomResult, setBomResult] = useState(null);

  const [salesStatus, setSalesStatus] = useState(null);
  const [savingCode, setSavingCode] = useState('');
  const [ext, setExt] = useState({ installed: false, status: 'idle', text: '' });
  const [cukBranchName, setCukBranchName] = useState('');
  const [cukBranchMsg, setCukBranchMsg] = useState('');
  const p2 = (n) => String(n).padStart(2, '0');
  const isoLocal = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const now0 = new Date();
  const [syncFrom, setSyncFrom] = useState(isoLocal(new Date(now0.getFullYear(), now0.getMonth(), 1)));
  const [syncTo, setSyncTo] = useState(isoLocal(now0));
  const setMonthRange = (offset) => {
    const d = new Date();
    const first = new Date(d.getFullYear(), d.getMonth() + offset, 1);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
    setSyncFrom(isoLocal(first));
    setSyncTo(isoLocal(offset === 0 && last > d ? d : last));
  };
  const setLastDays = (n) => { setSyncFrom(isoLocal(new Date(Date.now() - (n - 1) * 86400000))); setSyncTo(isoLocal(new Date())); };
  const [dishModal, setDishModal] = useState({ open: false, item: null });
  const [matModalOpen, setMatModalOpen] = useState(false);

  useEffect(() => {
    const onMsg = (e) => {
      if (e.source !== window || !e.data || e.data.source !== 'FEN_EXT') return;
      if (e.data.type === 'READY') setExt((x) => ({ ...x, installed: true, version: e.data.version }));
      if (e.data.type === 'STATUS') {
        setExt((x) => ({ ...x, installed: true, ...e.data.payload }));
        if (e.data.payload.status === 'done') fetchSalesStatus();
      }
    };
    window.addEventListener('message', onMsg);
    window.postMessage({ source: 'FEN_APP', type: 'PING' }, '*');
    return () => window.removeEventListener('message', onMsg);
  }, [branch]);

  const cukcukUrl = () => {
    const c = (currentBranch?.cukcuk_domain || currentBranch?.cukcuk_company_code || '').trim();
    if (!c) return '';
    if (/^https?:\/\//.test(c)) return c;
    return c.includes('.') ? `https://${c}` : `https://${c}.cukcuk.vn`;
  };

  useEffect(() => { setCukBranchName((currentBranch && currentBranch.cukcuk_branch_name) || ''); }, [currentBranch]);
  const purgeSynced = async () => {
    const typed = window.prompt(`Xóa TOÀN BỘ số liệu đã đồng bộ từ CUKCUK của chi nhánh "${currentBranch?.branch_name}" (doanh số, hóa đơn, tồn kho, mua hàng, công nợ, chứng từ chi).
Không xóa định lượng, đơn đặt hàng, ghép NVL.

Gõ mã chi nhánh "${branch}" để xác nhận:`);
    if (typed === null) return;
    const j = await (await fetch('/api/branches/purge-sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branchId: branch, confirm: typed.trim() }) })).json();
    alert(j.success ? '✅ Đã xóa số liệu đồng bộ. Hãy đồng bộ lại.' : '❌ ' + j.message);
    if (j.success) fetchSalesStatus();
  };
  const saveCukBranch = async () => {
    const j = await (await fetch('/api/branches/cukcuk-branch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branchId: branch, name: cukBranchName }) })).json();
    setCukBranchMsg(j.success ? '✅ Đã lưu' : '❌ ' + j.message);
    setTimeout(() => setCukBranchMsg(''), 2500);
  };

  const startExtSync = async () => {
    const url = cukcukUrl();
    if (!url) {
      alert('Chi nhánh chưa có Mã công ty CUKCUK (phần đầu địa chỉ ....cukcuk.vn). Hãy tạo lại chi nhánh với mã này.');
      return;
    }
    const p = (n) => String(n).padStart(2, '0');
    const fmt = (d) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    if (!syncFrom || !syncTo || syncFrom > syncTo) {
      alert('Khoảng ngày không hợp lệ: "Từ ngày" phải nhỏ hơn hoặc bằng "Đến ngày".');
      return;
    }
    // Token do Admin cấp để tiện ích gửi dữ liệu về app (tiện ích không có phiên đăng nhập)
    let syncToken = '';
    try { const t = await (await fetch('/api/auth/sync-token')).json(); syncToken = t.success ? t.data.token : ''; } catch (e) { /* bỏ qua */ }
    if (!syncToken) { alert('Không lấy được quyền đồng bộ. Hãy đăng nhập lại bằng tài khoản Admin.'); return; }
    setExt((x) => ({ ...x, status: 'waiting_login', text: 'Đang mở CUKCUK…', result: null }));
    window.postMessage({
      source: 'FEN_APP', type: 'START_SYNC',
      job: { branchId: branch, cukcukUrl: url, fromDate: syncFrom, toDate: syncTo, syncToken, cukcukBranchName: /^https?:\/\/|cukcuk\.vn/i.test(cukBranchName || '') ? '' : (cukBranchName || '').trim() }
    }, '*');
  };

  useEffect(() => {
    if (!branch) return;
    fetchBranch();
    fetchSalesStatus();
  }, [branch]);

  const fetchBranch = async () => {
    try {
      const res = await fetch(`/api/branches/${branch}`);
      const data = await res.json();
      if (data.success) setCurrentBranch(data.data);
    } catch (error) {
      console.error('Error fetching branch:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchSalesStatus = async () => {
    try {
      const res = await fetch(`/api/sales/status/${branch}`);
      const data = await res.json();
      if (data.success) setSalesStatus(data.data);
    } catch (error) {
      console.error('Error fetching sales status:', error);
    }
  };

  const saveMapping = async (cukcukCode, bomDishId) => {
    try {
      setSavingCode(cukcukCode);
      const res = await fetch('/api/sales/map', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branchId: branch, cukcukCode, bomDishId: bomDishId || null })
      });
      const data = await res.json();
      if (!data.success) alert('❌ Lỗi: ' + data.message);
      await fetchSalesStatus();
    } finally {
      setSavingCode('');
    }
  };

  const handleBomUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('file', file);
    formData.append('branchId', branch);

    try {
      setBomUploading(true);
      const res = await fetch('/api/bom/upload', {
        method: 'POST',
        body: formData
      });
      const data = await res.json();
      setBomResult(data);
      if (data.success) {
        alert(`✅ Tải định lượng thành công!\n- Món ăn: ${data.data.totalDishes}\n- Dòng định lượng: ${data.data.totalMaterials}\n- NVL khác nhau: ${data.data.uniqueMaterials}`);
      } else {
        alert('❌ Lỗi: ' + data.message);
      }
    } catch (error) {
      setBomResult({ success: false, message: error.message });
      alert('❌ Lỗi: ' + error.message);
    } finally {
      setBomUploading(false);
      e.target.value = '';
    }
  };

  if (!currentBranch && !loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-100">
        <div className="text-center">
          <p className="text-gray-600 mb-4">Chi nhánh không tìm thấy</p>
          <a href="/" className="text-blue-600 hover:underline">← Quay lại danh sách chi nhánh</a>
        </div>
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>Đồng Bộ CUKCUK & Tải BOM</title>
        <link href="https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css" rel="stylesheet" />
      </Head>

      <div className="min-h-screen bg-gray-50">
        <header className="bg-blue-800 text-white px-8 py-6 text-center">
          <div className="max-w-4xl mx-auto">
            <h1 className="text-2xl font-bold mb-2">🔄 Đồng Bộ & Tải Dữ Liệu</h1>
            <p className="text-blue-200">Chi nhánh: {currentBranch?.branch_name}</p>
          </div>
        </header>
        <BranchNav branch={branch} active="sync" branchName={currentBranch?.branch_name} />
        <NewDishModal
          open={dishModal.open}
          branch={branch}
          cukcukItem={dishModal.item}
          onClose={() => setDishModal({ open: false, item: null })}
          onCreated={() => { setDishModal({ open: false, item: null }); fetchSalesStatus(); }}
        />
        <NewMaterialModal
          open={matModalOpen}
          onClose={() => setMatModalOpen(false)}
          onCreated={() => { setMatModalOpen(false); alert('✅ Đã tạo nguyên vật liệu mới. Bạn có thể chọn nó khi tạo món.'); }}
        />

        <div className="max-w-6xl mx-auto p-8 space-y-8">
          {/* Section 1: Upload BOM */}
          <div className="bg-white rounded-lg shadow-lg overflow-hidden border-l-4 border-green-600">
            <div className="bg-green-50 px-6 py-4 border-b border-green-200">
              <h2 className="text-xl font-bold text-green-800">📄 Bước 1: Tải Định Lượng (BOM)</h2>
              <p className="text-sm text-green-700 mt-1">Upload file Excel chứa công thức và định lượng nguyên vật liệu</p>
            </div>
            <div className="p-6">
              <div className="border-2 border-dashed border-green-300 rounded-lg p-8 text-center hover:bg-green-50 transition cursor-pointer">
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleBomUpload}
                  disabled={bomUploading}
                  className="hidden"
                  id="bomFile"
                />
                <label htmlFor="bomFile" className="cursor-pointer block">
                  <p className="text-3xl mb-2">📊</p>
                  <p className="font-bold text-gray-800 mb-1">Click để chọn file hoặc kéo thả</p>
                  <p className="text-sm text-gray-600">Khuyến nghị file .xlsx gốc (CSV có thể mất dấu tiếng Việt). Tối đa 50MB</p>
                </label>
              </div>
              {bomUploading && <p className="text-center mt-4 text-blue-600">⏳ Đang tải...</p>}
              {bomResult && (
                <div className={`mt-4 p-4 rounded ${bomResult.success ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800'}`}>
                  <p className="font-bold">{bomResult.success ? '✅' : '❌'} {bomResult.message}</p>
                  {bomResult.data && (
                    <ul className="text-sm mt-2">
                      <li>- Món ăn: {bomResult.data.totalDishes}</li>
                      <li>- Dòng định lượng: {bomResult.data.totalMaterials}</li>
                      <li>- NVL khác nhau: {bomResult.data.uniqueMaterials} (mới: {bomResult.data.newMaterialsCreated})</li>
                      {bomResult.data.byCategory && Object.entries(bomResult.data.byCategory).map(([k, v]) => (
                        <li key={k} className="ml-4">• {k}: {v}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Section 2: Doanh số CUKCUK */}
          <div className="bg-white rounded-lg shadow-lg overflow-hidden border-l-4 border-purple-600">
            <div className="bg-purple-50 px-6 py-4 border-b border-purple-200">
              <h2 className="text-xl font-bold text-purple-800">🧾 Bước 2: Doanh Số Bán Hàng Từ CUKCUK</h2>
              <p className="text-sm text-purple-700 mt-1">Lấy từ báo cáo "Chi tiết doanh thu theo hóa đơn và mặt hàng" (phân hệ Báo cáo → Bán hàng) trên CUKCUK của chi nhánh</p>
            </div>
            <div className="p-6 space-y-4">
              <div className="border border-purple-200 rounded p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    onClick={startExtSync}
                    disabled={!ext.installed || ext.status === 'waiting_login' || ext.status === 'running'}
                    className="bg-purple-600 hover:bg-purple-700 text-white px-5 py-2 rounded font-bold disabled:opacity-50"
                  >
                    🔄 Đồng bộ từ CUKCUK (doanh số, tồn kho, nhà cung cấp)
                  </button>
                  <label className="text-sm font-semibold">Từ ngày <input type="date" value={syncFrom} onChange={(e) => setSyncFrom(e.target.value)} className="border p-2 rounded text-sm font-normal" /></label>
                  <label className="text-sm font-semibold">Đến ngày <input type="date" value={syncTo} onChange={(e) => setSyncTo(e.target.value)} className="border p-2 rounded text-sm font-normal" /></label>
                  <div className="flex flex-wrap gap-1 text-xs">
                    <button onClick={() => setMonthRange(0)} className="px-2 py-1 rounded border bg-gray-50 hover:bg-gray-100 font-semibold">Tháng này</button>
                    <button onClick={() => setMonthRange(-1)} className="px-2 py-1 rounded border bg-gray-50 hover:bg-gray-100 font-semibold">Tháng trước</button>
                    <button onClick={() => setLastDays(7)} className="px-2 py-1 rounded border bg-gray-50 hover:bg-gray-100 font-semibold">7 ngày</button>
                    <button onClick={() => setLastDays(30)} className="px-2 py-1 rounded border bg-gray-50 hover:bg-gray-100 font-semibold">30 ngày</button>
                  </div>
                  <span className="text-xs text-gray-500">Bấm nút → CUKCUK tự mở → bạn đăng nhập → app tự lấy doanh số, tồn kho theo ngày, nhà cung cấp và lịch sử mua.</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="font-semibold">Tên chi nhánh trên CUKCUK:</label>
                  <input name="cukcuk-branch-label" autoComplete="off" value={cukBranchName} onChange={(e) => setCukBranchName(e.target.value)} placeholder="Để trống nếu CUKCUK chỉ có 1 chi nhánh" className="border p-2 rounded" style={{ width: 300 }} />
                  <button onClick={saveCukBranch} className="px-3 py-2 rounded border bg-white hover:bg-gray-50 font-bold">Lưu</button>
                  {cukBranchMsg && <span className="font-bold">{cukBranchMsg}</span>}
                  <button onClick={purgeSynced} className="ml-auto px-3 py-2 rounded border border-red-300 bg-white text-red-600 hover:bg-red-50 font-bold">🗑 Xóa số liệu đã đồng bộ của chi nhánh này</button>
                  <span className="text-xs text-gray-500">Khi nhiều chi nhánh dùng chung một phần mềm bán hàng (ví dụ "FEN RESTAURANT", "Tiệm Yến"), nhập đúng tên chi nhánh như ở ô chọn chi nhánh trên CUKCUK để tiện ích lấy đúng số liệu.</span>
                </div>
                {ext.status !== 'idle' && (
                  <p className={`text-sm font-medium ${ext.status === 'error' ? 'text-red-700' : ext.status === 'done' ? 'text-green-700' : 'text-purple-800'}`}>
                    {ext.status === 'error' ? '❌ ' : ext.status === 'done' ? '✅ ' : '⏳ '}{ext.text}
                    {ext.status === 'done' && ext.result && ` Ghép được ${ext.result.matchedCodes}/${ext.result.totalCodes} mã món.`}
                  </p>
                )}
                {ext.installed && extOutdated(ext.version) && (
                  <div className="bg-orange-50 border-2 border-orange-400 rounded p-3 text-sm text-orange-900">
                    <p className="font-bold">🔔 Có bản cập nhật tiện ích mới: {EXT_LATEST} (bạn đang dùng {ext.version && ext.version !== '1.2.0' ? ext.version : 'bản cũ'})</p>
                    <p className="mt-1">Bản mới có thêm: đồng bộ ngày sinh khách hàng từ CUKCUK vào CRM. Cách cập nhật: <a href="/fen-cukcuk-extension.zip" download className="text-blue-700 underline font-bold">⬇ tải tiện ích (.zip)</a>, giải nén ghi đè lên thư mục cũ, rồi vào <b>chrome://extensions</b> bấm ⟳ (tải lại) ở tiện ích "Fen Izakaya - Đồng bộ CUKCUK" và F5 trang này.</p>
                  </div>
                )}
                <p className="text-xs text-gray-600">
                  Tiện ích Chrome bản mới nhất <b>{EXT_LATEST}</b>: <a href="/fen-cukcuk-extension.zip" download className="text-blue-700 underline font-bold">⬇ Tải tiện ích (.zip)</a>
                  {ext.installed ? ' · Nếu doanh thu hiện 0 hoặc thiếu công nợ, hãy tải bản này, giải nén ghi đè lên thư mục cũ rồi bấm ⟳ ở chrome://extensions.' : ''}
                </p>
                {!ext.installed && (
                  <div className="bg-yellow-50 border border-yellow-300 rounded p-3 text-sm text-yellow-900">
                    <p className="font-bold mb-1">Cần cài tiện ích Chrome một lần (không thấy tiện ích trên trình duyệt này):</p>
                    <ol className="list-decimal ml-5 space-y-1">
                      <li><a href="/fen-cukcuk-extension.zip" className="text-blue-700 underline">Tải tiện ích (.zip)</a> rồi giải nén ra một thư mục cố định.</li>
                      <li>Mở Chrome, vào <b>chrome://extensions</b>, bật <b>Chế độ nhà phát triển</b> (Developer mode).</li>
                      <li>Bấm <b>Tải tiện ích đã giải nén</b> (Load unpacked) và chọn thư mục vừa giải nén.</li>
                      <li>Quay lại trang này, tải lại trang (F5), nút đồng bộ sẽ sáng lên.</li>
                    </ol>
                  </div>
                )}
              </div>
              {!salesStatus || !salesStatus.range || !salesStatus.range.records || Number(salesStatus.range.records) === 0 ? (
                <p className="text-gray-600">Chưa có doanh số. Bấm nút "Đồng bộ doanh số từ CUKCUK" ở trên.</p>
              ) : (() => {
                const maps = salesStatus.mappings || [];
                const foodUnmatched = maps.filter(m => !m.bom_dish_id && m.cukcuk_kind === 'Món ăn');
                const otherUnmatched = maps.filter(m => !m.bom_dish_id && m.cukcuk_kind !== 'Món ăn');
                const matched = maps.filter(m => m.bom_dish_id).length;
                const fmt = (d) => new Date(d).toLocaleDateString('vi-VN');
                return (
                  <>
                    <div className="bg-purple-50 rounded p-4 text-sm text-purple-900">
                      <p>📅 Doanh số từ <b>{fmt(salesStatus.range.from_date)}</b> đến <b>{fmt(salesStatus.range.to_date)}</b> ({salesStatus.range.records} dòng món/ngày)</p>
                      <p>✅ Đã ghép với định lượng: <b>{matched}</b> món &nbsp;|&nbsp; ⚠️ Món ăn chưa ghép: <b>{foodUnmatched.length}</b> &nbsp;|&nbsp; Đồ uống/mặt hàng khác không có định lượng: {otherUnmatched.length}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => setDishModal({ open: true, item: null })} className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded text-sm font-bold">＋ Tạo món mới</button>
                      <button onClick={() => setMatModalOpen(true)} className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded text-sm font-bold">＋ Tạo nguyên vật liệu mới</button>
                    </div>
                    {foodUnmatched.length > 0 && (
                      <div>
                        <p className="font-bold text-gray-800 mb-2">Món ăn CUKCUK chưa khớp với định lượng — chọn món tương ứng:</p>
                        <div className="border rounded divide-y">
                          {foodUnmatched.map(m => (
                            <div key={m.cukcuk_code} className="p-3 flex items-center gap-3 text-sm">
                              <div className="w-1/3">
                                <p className="font-medium">{m.cukcuk_name}</p>
                                <p className="text-xs text-gray-500">{m.cukcuk_code} · đã bán {m.qty}</p>
                              </div>
                              {m.suggestion && (
                                <button
                                  disabled={savingCode === m.cukcuk_code}
                                  onClick={() => saveMapping(m.cukcuk_code, m.suggestion.dish_id)}
                                  className="shrink-0 bg-green-600 hover:bg-green-700 text-white px-3 py-2 rounded text-xs font-bold disabled:opacity-50"
                                  title={`Độ giống ${Math.round(m.suggestion.score * 100)}%`}
                                >
                                  ✔ {m.suggestion.dish_name}
                                </button>
                              )}
                              <SearchSelect
                                className="flex-1"
                                disabled={savingCode === m.cukcuk_code}
                                value=""
                                options={(salesStatus.bomDishes || []).map(d => ({ value: d.dish_id, label: d.dish_name }))}
                                onChange={(v) => v && saveMapping(m.cukcuk_code, v)}
                                placeholder="🔍 Tìm món trong định lượng…"
                              />
                              <button
                                onClick={() => setDishModal({ open: true, item: { code: m.cukcuk_code, name: m.cukcuk_name } })}
                                className="shrink-0 bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 rounded text-xs font-bold"
                                title="Món này chưa có trong file định lượng: tạo món mới và định lượng"
                              >
                                ＋ Tạo món mới
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>

          {/* Next Step */}
          <div className="bg-blue-50 border-l-4 border-blue-600 p-6 rounded-lg">
            <h3 className="font-bold text-blue-800 mb-2">✅ Bước Tiếp Theo</h3>
            <p className="text-sm text-blue-700 mb-4">
              Sau khi hoàn thành 2 bước trên, bạn có thể lập kế hoạch mua hàng!
            </p>
            <a
              href={`/purchase-plan?branch=${branch}`}
              className="inline-block bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded font-bold"
            >
              📊 Lập Kế Hoạch Mua →
            </a>
          </div>

          {/* Back Link */}
          <div className="text-center">
            <a href="/" className="text-blue-600 hover:underline">← Quay lại danh sách chi nhánh</a>
          </div>
        </div>
      </div>
    </>
  );
}
