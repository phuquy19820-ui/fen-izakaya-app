// Menu mới: tên món -> nhóm, theo báo cáo "Hiệu suất bán theo nhóm món" (132 món) do chủ quán cung cấp.
const GROUPS = {
  'Mồi Bén Style Fen': 'Hủ Tiếu Hải Sản Áp Chảo;Đậu Hủ Tẩm Hành Style Fen;Phá Lẩu Sốt Miso;Bánh Phồng Tôm Hải Sản Áp Chảo;Tép Mỡ Triều Khúc Style Fen;Thủ Linh Nướng Hành Poro;Trứng Onsen Sốt Me Cay;Gân Bò Xào Sa Tế;Nem Chua Rán Dưa Chua;Gà Hấp Mắm Nhĩ (1/2 con);Cơm Chiên Tỏi;Mồng Tơi Xào Tôm Khô;Dồi Sụn Nướng;Thịt Luộc Cà Pháo;Cơm Chiên Dưa Bò;Phèo Non Nướng Sa Tế;Lá Sách Xào Dưa Chua;Lòng Xào Dưa Chua;Bao Tử Hầm Tiêu;Lòng Thập Cẩm Hấp Hành Gừng;Cá Lăng Nướng Sa Tế',
  'Gỏi & Khô': 'Khô Mực Nướng;Gỏi Khô Bò Đen Phú Sĩ;Khô Cá Chỉ Vàng Nướng;Khô Mực Chiên Nước Mắm;Gỏi Bò Bóp Thấu;Cá Hồi Sốt Thái;Da Cá Sấy Rắc Muối;Khô Cá Đù Nướng Mắm Me;Tôm Khô Rang Muối Tắc;Bò Mỹ Cuộn Cải Bẹ Xanh',
  'Lẩu': 'Lẩu Gà Tiềm Ớt Hiểm (1/2 | nguyên con);Lẩu Cá Lăng Nấu Măng Chua',
  'Snack': 'Khoai Tây Muối Cau;Đậu Nành Scipy Muối;Sườn Bắp Muối Tỏi;Phô Mai Kéo Sợi Wasabi;Khoai Lang Quét Bơ;Củ Sen Chiên;Hàu Hyogo Nhật 3 Vị',
  'Salad': 'Salad Cá Ngừ Dầu;Salad Nấm Trứng;Tarta Cá Ngừ;Salad Dưa Leo;Rong Biển Trộn Mè;Rong Nho Sốt Mè;Tarta Cá Hồi',
  'Yakitori': 'Gà Viên;Ba Rọi Heo Nướng;Nọng Heo Nướng;Tổ Ong Nướng;Sụn Ức Gà;Bạch Tuộc Nướng;Cá Hồi Mentaiko;Xiên Sò Điệp;Bacon Cuộn Măng Tây;Mề Gà Nướng;Thịt Ức Gà;Ba Rọi Cuộn Kim Châm;Tôm Sú Nướng;Tim Gà;Xiên Gà Hành Paro;Bacon Cuộn Trứng;Da Gà Nướng Tỏi;Trứng Gà Non;Nấm Đùi Gà;Đậu Bắp;Bắp Mỹ;Cà Tím Miso;Nấm Hương Nướng',
  'Roll & Sushi': 'Maki Hải Sản Chiên Xù;Cơm Cuộn Lươn Bơ;Cơm Cuộn Cầu Vồng Aburi;Cơm Cuộn Cá Hồi Lòng Đỏ Trứng;Cơm Cuộn Cá Hồi Miso;Cơm Cuộn Tôm Tempura',
  'Hot Dishes': 'Mề Gà Xào Bông Hẹ;Bánh Xếp Gyoza;Mực Sốt Teri;Đậu Hủ Ba Chỉ Bò Sốt Teri;Gà Xào Mala',
  'Soup': 'Nghêu Hấp Miso;Soup Miso Trong Biển;Soup Gân Bò Kim Chi;Oden Kaisen;Soup Kim Chi Sườn Bò',
  'Fried & Karaage': 'Bò Sancho;Chân Gà Xóc Muối Tỏi;Tôm Chiên Furai;Tôm Nhỏ Karaage;Sụn Ức Gà Xóc Muối Tỏi;Râu Mực Chiên Giòn;Gà Chiên Karaage',
  'Rice & Noodles': 'Bò Fuji Smoke Giòn;Cơm Chiên Bò Fuji;Udon Cua XO;Mì DanDan Xá Xíu Vịt;Cơm Chiên Bò;Cơm Chiên Cá Hồi;Cơm Lươn Nhật;Mì Ramen Chasiu;Mì Ramen Xào Bò',
  'Grill': 'Xá Xíu Cổ Heo Nướng;Cá Cam Nướng;Đầu Cá Hồi Nướng;Cá Saba Nướng;Lươn Nhật Nướng (1/2 | nguyên con)',
  'Sashimi': 'Sashimi Cá Cam;Sashimi Cá Hồi;Sashimi Bụng Cá Hồi;Sashimi Sò Đỏ;Sashimi Bạch Tuộc;Sashimi Cá Ngừ;Tako Wasabi;Hàu Hyogo Nhật Ponzu;Combo 3 Loại Sashimi;Combo 6 Loại Sashimi',
  'Cá Đuối': 'Nộm Cá Đuối Hoa Chuối Ponzu;Khô Vây Cá Đuối Nhật Mắm Me Cay;Cá Đuối Karaage Mắm Tỏi;Cá Đuối Om Dưa Chua;Cá Đuối Curry Fen;Lẩu Cá Đuối Măng Chua',
  'Fen Signature': 'Lươn Nhật Unagi Xúc Bánh Đa;Lươn Nhật Unagi Yaki Lá Lốt;Heo Tộc Yaki;Bò Fuji Sốt Yakiniku;Gyutan Lúc Lắc Tiêu Xanh;Vịt Karaage Mắm Tỏi;Bắp Nướng Shoyu Mỡ Hành;Chả Mực Hạ Long Sốt Mentaiko;Mẹt Gà Tô Hội'
};

// So tên bỏ dấu, bỏ phần trong ngoặc, ký tự đặc biệt
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const BY_NAME = new Map();
Object.entries(GROUPS).forEach(([group, list]) => list.split(';').forEach((name) => BY_NAME.set(norm(name), { group, name })));

// Tên trên phần mềm bán hàng (CUKCUK) viết khác tên trong menu mới: "tên CUKCUK = tên menu mới"
const ALIASES = `Thịt Ức Gà Nướng=Thịt Ức Gà;Đậu nành Spicy Muối=Đậu Nành Scipy Muối;Đậu Nành Xóc muối=Đậu Nành Scipy Muối;Đậu nành xóc muối cay=Đậu Nành Scipy Muối;Đậu Nành Nhật Xóc Muối=Đậu Nành Scipy Muối;Đậu Bắp Nướng=Đậu Bắp;Soup Miso Rong Biển=Soup Miso Trong Biển;Gà Viên Tsukune=Gà Viên;Tim Gà Nướng=Tim Gà;Khoai Tây Múi Cau=Khoai Tây Muối Cau;Tổ Ong Bò Nướng=Tổ Ong Nướng;Sụn Ức Gà Nướng=Sụn Ức Gà;Râu Mực Chiên Giòn - Karrage=Râu Mực Chiên Giòn;Bạch Tuột Nướng=Bạch Tuộc Nướng;Ba Rọi Bò Cuộn Nấm Kim Châm=Ba Rọi Cuộn Kim Châm;Củ Sen Chiên KYUMI=Củ Sen Chiên;Trứng Gà Non Nướng Teri=Trứng Gà Non;Gà hấp mắm nhĩ 1/2 con=Gà Hấp Mắm Nhĩ;Bắp Mỹ Nướng=Bắp Mỹ;Cá Hồi Sashimi=Sashimi Cá Hồi;Bụng Cá Hồi Sashimi=Sashimi Bụng Cá Hồi;Sò Đỏ Sashimi=Sashimi Sò Đỏ;Cá Ngừ Sashimi=Sashimi Cá Ngừ;Bạch Tuộc Sashimi=Sashimi Bạch Tuộc;Cá Cam Sashimi=Sashimi Cá Cam;Udon Cua X.O=Udon Cua XO;Bánh Phồng Tôm Xào Hải Sản Áp Chảo=Bánh Phồng Tôm Hải Sản Áp Chảo;Bánh Xếp=Bánh Xếp Gyoza;Nấm Đùi Gà Nướng Shoyu=Nấm Đùi Gà;Combo 3 Loại=Combo 3 Loại Sashimi;Combo 6 Loại=Combo 6 Loại Sashimi;Salad Cá Ngừ Ngâm Dầu=Salad Cá Ngừ Dầu;Nấm Hương Nướng Shoyu=Nấm Hương Nướng;Thú Linh Nướng Hành Paro=Thủ Linh Nướng Hành Poro;Khô Vây Cá Đuối Mắm Me Cay=Khô Vây Cá Đuối Nhật Mắm Me Cay;Cá Saba Nướng - Shio Yaki=Cá Saba Nướng;Soup Kimchi Sườn Bò=Soup Kim Chi Sườn Bò;Phèo Non Nướng Sa Tế Xả=Phèo Non Nướng Sa Tế;Tép Mỡ Triều Khúc=Tép Mỡ Triều Khúc Style Fen;Lươn Nướng (Nửa Con)=Lươn Nhật Nướng;Lươn Nướng Nguyên Con=Lươn Nhật Nướng;Đầu Cá Hồi Nướng Shio/Teri=Đầu Cá Hồi Nướng;Cá Hồi Nướng Mentaiko=Cá Hồi Mentaiko;Cà Tím Nướng Miso=Cà Tím Miso;Lẩu Cá Lăng Măng Chua=Lẩu Cá Lăng Nấu Măng Chua;Sashimi Hàu Ponzu=Hàu Hyogo Nhật Ponzu;Đậu Hủ Ba chỉ Sốt Teri=Đậu Hủ Ba Chỉ Bò Sốt Teri;Lẩu Gà Ớt Hiểm (Nửa Con)=Lẩu Gà Tiềm Ớt Hiểm;Lẩu Gà Ớt Hiểm (Nguyên Con)=Lẩu Gà Tiềm Ớt Hiểm;Cá Đuối Karrage Mắm Tỏi=Cá Đuối Karaage Mắm Tỏi;Hàu Hyogo Sốt Smoke=Hàu Hyogo Nhật 3 Vị;Hàu Hyogo Sốt Spacy=Hàu Hyogo Nhật 3 Vị;Hàu Hyogo Phô Mai=Hàu Hyogo Nhật 3 Vị;Phá lấu nấu miso=Phá Lẩu Sốt Miso`;
const raw = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
const ALIAS = new Map(ALIASES.split(';').map((p) => { const [a, b] = p.split('='); return [raw(a), BY_NAME.get(norm(b))]; }));
// Món trên menu mới ứng với một tên bán hàng; nhiều mã (nửa / nguyên con, các loại sốt…) có thể cùng một món
const menuItemOf = (name) => ALIAS.get(raw(name)) || BY_NAME.get(norm(name)) || null;
const newGroupOf = (name) => (menuItemOf(name) || {}).group || '';

module.exports = { GROUP_NAMES: Object.keys(GROUPS), newGroupOf, menuItemOf, ALIAS };
