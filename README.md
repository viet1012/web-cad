# Web CAD

Web app vẽ và sửa bản vẽ 2D, mở và lưu DWG/DXF ngay trên trình duyệt. Xây trên MLightCAD.

## Chạy

Cần Node.js 20 trở lên.

```bash
npm install
npm run dev      # vừa sửa code vừa xem
npm run build    # tạo thư mục dist/
npm start        # chạy bản đã build tại http://localhost:4173
npm test         # kiểm tra đọc ghi DWG/DXF, bảng, layout (cần Node.js 22.18 trở lên)
```

`dist/` là web tĩnh, chép lên IIS, Nginx hay thư mục static của Spring Boot đều được.
IIS cần thêm MIME `.wasm` = `application/wasm`. Nên chạy qua HTTPS: khi đó nút Lưu ghi thẳng
vào file đã chọn, còn HTTP thường thì trình duyệt chỉ cho tải file về.

## Phần đã thêm so với MLightCAD

| Nhóm | Lệnh |
|---|---|
| File | `SAVE` (Ctrl+S), `SAVEAS`: DWG 2000, 2004, 2010, 2013, 2018 và DXF; tự động lưu nền mỗi phút khi bạn ngơi tay và khi rời tab, khôi phục ở màn hình bắt đầu |
| Vẽ | `TEXT` (DT), `TABLE` (TB), `TABLEDIT` (TE), `DONUT` (DO), `DIVIDE` (DIV), `MEASURE` (ME) |
| Sửa | `BREAK` (BR), `BREAKATPOINT`, `LENGTHEN` (LEN), `ALIGN` (AL), `MATCHPROP` (MA) |
| In, layout | `PLOT` (khổ A4 đến A0, tỉ lệ, khoanh vùng), `LAYOUT` (LO), `MVIEW` (MV) |
| Dọn dẹp | `OVERKILL` (OK), `PURGE` (PU) |
| Lịch sử (tab History) | `HISTORY` (HI) xem các phiên bản, `SAVEVERSION` (SV) tạo mốc có ghi chú, `COMPARE` so với file DWG/DXF khác |
| Nhập liệu | Gõ `100,50` và `100<45` ngay tại con trỏ; gõ `All` khi các lệnh trên yêu cầu chọn đối tượng |

## Lịch sử và so sánh

- Mỗi lần mở file, lưu file hoặc bấm Tạo mốc sẽ ghi một bản. Nội dung không đổi thì không ghi trùng.
- Lịch sử gắn với tên file (không phân biệt DWG hay DXF) và nằm trong IndexedDB của trình duyệt.
  Xoá dữ liệu trình duyệt là mất lịch sử; đổi máy hoặc đổi trình duyệt thì không thấy.
- Hai file khác nhau nhưng trùng tên sẽ chung một lịch sử.
- Mỗi bản vẽ giữ 40 bản không ghi chú gần nhất. Bản có ghi chú không tự xoá.
- File gốc được cất nguyên từng byte mỗi khi mở, tải lại ở cuối tab History. Mỗi bản vẽ giữ bản cũ nhất
  và 2 bản mới nhất, tổng cộng tối đa 20 file.
- Trang so sánh chạy trong iframe `compare.html`. Nếu đặt sau Spring Security, cần cho phép
  `X-Frame-Options: SAMEORIGIN` (mặc định là DENY).

## Giới hạn đã biết

- Sau khi mở file và sau khi lưu DWG, app đếm lại đối tượng theo loại và báo nếu thiếu. Phép đếm không thấy được
  thay đổi bên trong một đối tượng, và không biết thứ mà bộ đọc DWG bỏ qua ngay từ đầu. Vẫn nên giữ file gốc.
- `TABLE` tạo đối tượng TABLE thật. Bảng thành block (nét và chữ) trong hai trường hợp: lưu DWG 2000, hoặc bảng đã
  bị `SCALE`, `MIRROR`. `TABLEDIT` không sửa bảng có ô gộp (trừ hàng tên bảng), ô chứa block, field hay chữ định dạng.
- `LAYOUT` Undo được. Undo việc xoá layout thì layout trở lại nhưng màn hình vẫn ở Model.
- Chưa có: dựng khối 3D, ràng buộc tham số, AutoLISP, dynamic block, nhiều người cùng sửa.
- Tab AI chỉ hoạt động khi tự cấu hình mô hình. Trước khi gửi tới máy chủ ngoài mạng nội bộ, app hỏi lại, và nhớ
  câu đồng ý tới khi đóng tab. Mô hình chạy trong máy hoặc mạng nội bộ thì không hỏi.

## Phông chữ

Mặc định app lấy phông SHX từ kho công khai của MLightCAD qua jsDelivr. Nếu mạng chặn, app dùng
Liberation Sans đi kèm (đủ tiếng Việt), nên chữ có thể khác nét so với AutoCAD.
Muốn dùng kho nội bộ: đặt `VITE_CAD_DATA_URL` trong `.env` trỏ tới thư mục có `fonts/fonts.json`
và `templates/acadiso.dxf`, rồi build lại.

## Cấu trúc

```
src/commands/   các lệnh mới; thêm lệnh thì khai báo trong register.ts
src/io/         mở, lưu, DWG, tự động lưu; exportDxf.ts dựa vào hàm nội bộ của data-model 1.17.0
src/ui/         thanh trên cùng, màn hình bắt đầu, hộp thoại
src/perf/       chống đứng máy: chạy tiếp khi tab ẩn, tự vẽ lại khi card đồ hoạ nối lại
src/compare/    trang so sánh hai bản vẽ
src/ai/         hỏi trước khi gửi bản vẽ cho AI bên ngoài
test/           kiểm tra tự động, chạy bằng npm test
src/dwgio/      bộ đọc/ghi DWG đã biên dịch sang WebAssembly
native/dwgio/   mã Rust của bộ đó
```

Biên dịch lại bộ DWG khi cần:

```bash
cd native/dwgio
cargo build --release --lib --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir ../../src/dwgio target/wasm32-unknown-unknown/release/dwgio.wasm
```
