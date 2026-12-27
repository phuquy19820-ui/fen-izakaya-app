import React, { useState, useEffect, useMemo } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import BranchNav from '../components/BranchNav';
import DataTable, { filterRows, sortRows } from '../components/DataTable';

export default function CatalogSummary() {
  const router = useRouter();
  const { branch } = router.query;
  const [branchInfo, setBranchInfo] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState('all');
  const [filters, setFilters] = useState({});
  const [sort, setSort] = useState(null);

  useEffect(() => { if (branch) fetch(`/api/branches/${branch}`).then((r) => r.json()).then((d) => d.success && setBranchInfo(d.data)).catch(() => {}); }, [branch]);
  useEffect(() => {
    fetch('/api/catalog-summary').then((r) => r.json()).then((j) => (j.success ? setData(j.data) : setError(j.message))).catch((e) => setError(e.message));
  }, []);

  const rows = useMemo(() => (data ? data.rows : []).filter((r) => view === 'all' || (view === 'common' ? r.used === data.branches.length : view === 'vtth' ? r.type === 'ccdc' : !!r.codes[view])), [data, view]);
  const columns = data ? [
    { key: 'group', label: 'Nhóm hàng', width: 130, type: 'select' },
    { key: 'subGroup', label: 'Nhóm hàng chi tiết', width: 210, type: 'select' },
    { key: 'name', label: 'Tên sản phẩm', minWidth: 240, type: 'text' },
    { key: 'spec', label: 'Quy cách', width: 150, type: 'text' },
    { key: 'unit', label: 'ĐVT', width: 70, type: 'select', align: 'center' },
    ...data.branches.map((b) => ({ key: `b_${b.id}`, label: b.name, width: 100, type: 'select', align: 'center', get: (r) => (r.codes[b.id] ? 'Có' : ''), render: (r) => (r.codes[b.id] ? <span className="font-bold text-green-700" title={`Mã: ${r.codes[b.id]}`}>Có</span> : '') })),
    { key: 'used', label: 'Số CN sử dụng', width: 90, type: 'number', align: 'center' }
  ] : [];
  const visible = data ? sortRows(filterRows(rows, columns, filters), columns, sort) : [];
  const tabs = data ? [['all', 'Tổng hợp'], ...data.branches.map((b) => [b.id, b.name]), ['common', `Dùng cả ${data.branches.length} CN`], ['vtth', 'VTTH / CCDC']] : [];

  return (
    <>
      <Head>
        <title>Tổng hợp danh sách sản phẩm</title>
        <link href="https://cdn.jsdelivr.net/npm/tailwindcss@2.2.19/dist/tailwind.min.css" rel="stylesheet" />
      </Head>
      <div className="min-h-screen bg-gray-100 text-sm">
        <header className="pl-14 pr-3 sm:px-6 py-3 text-center text-white" style={{ backgroundColor: '#1e3a8a' }}>
          <h1 className="text-lg font-bold tracking-wide">TỔNG HỢP DANH SÁCH SẢN PHẨM{data ? ` ${data.branches.length} CHI NHÁNH` : ''}</h1>
          <p className="text-xs opacity-80">{data ? data.branches.map((b) => b.name).join(' – ') : ''} · tự cập nhật theo dữ liệu đồng bộ CUKCUK</p>
        </header>
        <BranchNav branch={branch} active="plan" branchName={branchInfo?.branch_name} />
        <div className="p-2 sm:p-4 space-y-2">
          {error && <p className="text-red-600 font-bold">❌ {error}</p>}
          {!data ? (!error && <p className="p-4 text-gray-600">Đang tổng hợp sản phẩm các chi nhánh…</p>) : (
            <>
              <div className="flex flex-wrap gap-2 text-center">
                {[['Tổng mã SP', data.total], ...data.branches.map((b) => [b.name, b.count]), [`Dùng cả ${data.branches.length} CN`, data.common]].map(([label, n]) => (
                  <div key={label} className="bg-white border rounded px-4 py-2" style={{ minWidth: 130 }}><div className="text-gray-600 font-bold text-xs">{label}</div><div className="text-lg font-bold text-blue-800">{n}</div></div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {tabs.map(([k, label]) => <button key={k} onClick={() => setView(k)} className={`px-3 py-1.5 rounded font-bold border ${view === k ? 'bg-blue-600 text-white' : 'bg-white text-gray-700'}`}>{label}</button>)}
                <span className="self-center text-gray-500">Đang hiện {visible.length} sản phẩm · rê chuột vào chữ "Có" để xem mã hàng</span>
              </div>
              <DataTable columns={columns} allRows={rows} rows={visible} rowKey={(r) => r.name} filters={filters} onFiltersChange={setFilters} sort={sort} onSortChange={setSort} maxHeight="calc(100vh - 330px)" />
            </>
          )}
        </div>
      </div>
    </>
  );
}
