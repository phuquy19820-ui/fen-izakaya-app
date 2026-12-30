import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { canUse } from './permissions';
import PriceAlerts from './PriceAlerts';
import BackButton from './BackButton';

// Menu chính: mục có `children` là danh sách xổ xuống gom các tab báo cáo của mục đó.
// Trang đích đọc tham số ?tab=... để mở đúng tab.
export const NAV_ITEMS = [
  { key: 'plan', href: '/purchase-plan', label: '📊 Kế hoạch mua', children: [
    { label: 'Kế hoạch mua hàng', href: '/purchase-plan' },
    { label: 'Tổng hợp danh sách sản phẩm 3 Chi nhánh', href: '/catalog-summary' },
    { label: 'Báo cáo tiêu hao NVL theo định lượng', href: '/material-usage' },
    { label: 'Xuất – nhập – tồn NVL / hàng hóa / CCDC', href: '/material-stock' },
    // Đặt hàng: dùng quyền 'kitchen' riêng
    { label: '📝 Phiếu đặt hàng Bếp', href: '/dept-orders', tab: 'kitchen', perm: 'kitchen' },
    { label: '📝 Phiếu đặt hàng Vận hành', href: '/dept-orders', tab: 'ops', perm: 'kitchen' },
    { label: 'Tổng hợp đặt hàng theo ngày', href: '/dept-orders', tab: 'summary', perm: 'kitchen' },
    { label: 'Theo dõi giao hàng Bếp (so với đơn)', href: '/kitchen-orders', perm: 'kitchen' },
    { label: '🚚 Đơn đặt hàng theo nhà cung cấp', href: '/supplier-orders' }
  ] },
  { key: 'sales', href: '/sales-report', label: '💰 Doanh thu theo món', children: [
    { label: 'Theo món', href: '/sales-report', tab: 'dish' },
    { label: 'Theo ngày', href: '/sales-report', tab: 'day' },
    { label: 'Phân tích menu (cắt món)', href: '/sales-report', tab: 'menu' }
  ] },
  { key: 'revenue', href: '/revenue-report', label: '📈 Báo cáo doanh thu', children: [
    { label: 'Dashboard', href: '/revenue-report', tab: 'dash' },
    { label: 'Báo cáo tháng', href: '/revenue-report', tab: 'month' },
    { label: 'Nhóm khách', href: '/revenue-report', tab: 'cust' },
    { label: 'So sánh tăng/giảm', href: '/revenue-report', tab: 'cmp' },
    { label: 'Tốc độ bán món', href: '/revenue-report', tab: 'speed' }
  ] },
  { key: 'stock', href: '/stock-report', label: '📦 Tồn kho' },
  { key: 'suppliers', href: '/suppliers', label: '🚚 Nhà cung cấp', children: [
    { label: 'Theo nhà cung cấp', href: '/suppliers', tab: 'suppliers' },
    { label: 'Theo nguyên vật liệu', href: '/suppliers', tab: 'materials' }
  ] },
  { key: 'books', href: '/purchase-books', label: '📒 Sổ mua hàng', children: [
    { label: 'Mua hàng theo NVL từng ngày', href: '/purchase-books', tab: 'daily' },
    { label: 'Sổ nhập hàng theo NCC & NVL', href: '/purchase-books', tab: 'book' },
    { label: 'Sổ theo dõi đơn đặt hàng', href: '/purchase-books', tab: 'orders' },
    { label: 'Nhập thực tế so với đơn đặt hàng', href: '/purchase-books', tab: 'compare' },
    { label: 'So sánh đơn giá mua', href: '/purchase-books', tab: 'price' },
    { label: 'Đơn vị tính quy đổi', href: '/purchase-books', tab: 'units' }
  ] },
  { key: 'payables', href: '/payables', label: '💳 Công nợ NCC', children: [
    { label: 'Công nợ theo NCC', href: '/payables', tab: 'debt' },
    { label: 'Chứng từ chi', href: '/payables', tab: 'pay' }
  ] },
  { key: 'cashflow', perm: 'payables', href: '/cashflow', label: '💹 Phân tích dòng tiền' },
  { key: 'sync', href: '/sync-cukcuk', label: '🔄 Đồng bộ & ghép món' }
];

const hrefOf = (it, branch) => `${it.href}?branch=${branch || ''}${it.tab ? `&tab=${it.tab}` : ''}`;

export default function BranchNav({ branch, active, branchName }) {
  const { user } = useAuth();
  const [open, setOpen] = useState('');
  const [cur, setCur] = useState({ path: '', tab: '' });
  const ref = useRef(null);
  useEffect(() => {
    try { const q = new URLSearchParams(window.location.search); setCur({ path: window.location.pathname, tab: q.get('tab') || '' }); } catch (e) { /* bỏ qua */ }
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(''); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const childActive = (c, it) => cur.path === c.href && (c.tab ? cur.tab === c.tab || (!cur.tab && c === it.children.find((x) => x.href === c.href)) : true);
  // Mục con dùng quyền riêng (nếu có) hoặc quyền của menu; menu hiện khi còn ít nhất một mục con được phép
  const items = NAV_ITEMS.map((it) => (it.children ? { ...it, children: it.children.filter((c) => canUse(user, c.perm || it.perm || it.key)) } : it))
    .filter((it) => (it.children ? it.children.length > 0 : canUse(user, it.perm || it.key)));
  return (
    <nav ref={ref} className="bg-white border-b px-3 sm:px-6 py-2 flex flex-wrap items-center gap-2 text-sm relative z-30">
      <BackButton />
      <a href="/" className="text-gray-500 hover:text-blue-700 mr-2">← Chi nhánh{branchName ? `: ${branchName}` : ''}</a>
      {items.map((it) => {
        const on = (active === 'orders' ? 'plan' : active) === it.key; // các trang đặt hàng thuộc menu Kế hoạch mua
        const cls = `px-3 py-1.5 rounded font-bold ${on ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`;
        if (!it.children) return <a key={it.key} href={hrefOf(it, branch)} className={cls}>{it.label}</a>;
        return (
          <div key={it.key} className="sm:relative" onMouseEnter={() => setOpen(it.key)} onMouseLeave={() => setOpen((o) => (o === it.key ? '' : o))}>
            <button type="button" onClick={() => setOpen((o) => (o === it.key ? '' : it.key))} className={cls}>{it.label} <span className="text-xs">▾</span></button>
            {open === it.key && (
              <div className="absolute left-3 right-3 sm:right-auto sm:left-0 top-full pt-1" style={{ minWidth: 240 }}>
                <div className="bg-white border rounded-lg shadow-lg py-1">
                  {it.children.map((c) => (
                    <a key={c.label} href={hrefOf(c, branch)} className={`block px-4 py-3 hover:bg-blue-50 ${on && childActive(c, it) ? 'font-bold text-blue-700 bg-blue-50' : 'text-gray-700'}`}>{c.label}</a>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
      <PriceAlerts branch={branch} />
    </nav>
  );
}
