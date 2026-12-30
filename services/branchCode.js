// Mã chi nhánh dùng trong số phiếu (BEP-HN-1/12-2026, NCC-PVC-2/12-2026)
const BRANCH_CODE = { CN_HANOI: 'HN', '91PVC': 'PVC', '110TDX': 'TDX' };
module.exports = (id) => BRANCH_CODE[id] || String(id).replace(/[^A-Za-z0-9]/g, '').substring(0, 8).toUpperCase();
