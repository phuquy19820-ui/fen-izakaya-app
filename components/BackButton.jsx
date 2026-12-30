import React from 'react';

// Quay lại màn hình trước. Trang đang mở màn hình con (vd: chi tiết đơn) có thể tự xử lý bằng cách
// nghe sự kiện 'fen-back' và gọi preventDefault(); nếu không thì quay lại theo lịch sử trình duyệt.
export default function BackButton({ className = '' }) {
  const back = () => {
    if (!window.dispatchEvent(new CustomEvent('fen-back', { cancelable: true }))) return;
    if (window.history.length > 1) window.history.back();
    else window.location.href = '/';
  };
  return (
    <button type="button" onClick={back} className={`no-print print:hidden px-3 py-1.5 rounded font-bold border border-blue-600 text-blue-700 bg-white hover:bg-blue-50 ${className}`} title="Quay lại màn hình trước">
      ← Quay lại
    </button>
  );
}

export function useBack(active, handler) {
  React.useEffect(() => {
    if (!active) return undefined;
    const f = (e) => { e.preventDefault(); handler(); };
    window.addEventListener('fen-back', f);
    return () => window.removeEventListener('fen-back', f);
  });
}
