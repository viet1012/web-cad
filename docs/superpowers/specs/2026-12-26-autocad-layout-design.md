# Giao diện S-CAD bố trí như AutoCAD

Đã duyệt ngày 26/12/2026: kiểu Ribbon, cách A (sắp xếp lại trên bộ giao diện đang có).

## Mục đích

Người quen AutoCAD mở S-CAD là tìm được lệnh ngay, không phải học lại chỗ đặt nút.

## Các cách đã cân nhắc

- **A. Sắp xếp lại trên ribbon của thư viện (đã chọn).** Nhanh, ít rủi ro, vẫn nâng cấp được thư viện. Một vài chi tiết không giống hẳn.
- **B. Tự viết lại toàn bộ giao diện.** Kiểm soát từng chi tiết, nhưng lâu, dễ lỗi và phải tự bảo trì.

## Bước 1: khung giao diện

- Thanh trên cùng: logo, Quick Access (New, Open, Save, Save As, Plot, Undo, Redo), tên bản vẽ ở giữa kèm dấu `*` khi chưa lưu,
  bên phải là trạng thái, Xem toàn bộ, Lịch sử.
- Lệnh bổ sung nằm đúng nhóm: Draw, Modify, Annotation, Properties ở tab Home. Bỏ tab "Tools+".
- Tab mới: Annotate, 3D Tools, Manage, Output. Các hướng nhìn 3D nằm ở tab View.
- Thứ tự tab: Home, Insert, Annotate, 3D Tools, View, Manage, Output, rồi tới các tab còn lại.
- Màu tối kiểu xanh xám, nền vùng vẽ `#212830`. Giao diện sáng giữ nguyên.
- Phím: F3 Osnap, F8 Ortho (đã có), F10 Polar, F12 Dynamic Input, Ctrl+1 Properties, Ctrl+O, Ctrl+P, Ctrl+S, Ctrl+Shift+S.

## Bước 2: hộp thoại Plot

Bố trí như hộp Plot của AutoCAD: chọn Model hoặc layout, PDF hoặc máy in, khổ giấy, vùng in (Extents, Display, Window, Layout),
lệch tâm, tỉ lệ, màu hay đen trắng, xem trước nét vẽ thật, nhớ thiết lập lần in trước.
Chưa làm: file CTB riêng, in nhiều layout một lần.

## Bước 3: lưới

Lưới (F7) và bắt lưới (F9), kèm nút ở thanh trạng thái. Đã có sẵn trên main từ commit `69ef857`, không cần làm nữa.

## Giới hạn

- Không dùng logo, tên hay bộ icon của Autodesk.
- Trình duyệt giữ Ctrl+N, nên tạo bản vẽ mới bằng nút hoặc lệnh `QNEW`.
- Trang web không đọc được danh sách máy in; chọn máy in ở hộp thoại của trình duyệt.
