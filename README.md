# S-CAD

Web app vẽ và sửa bản vẽ 2D, dựng khối 3D, mở và lưu DWG/DXF ngay trên trình duyệt. Xây trên MLightCAD.

## Chạy

Cần Node.js 20 trở lên.

```bash
npm install
npm run dev      # vừa sửa code vừa xem
npm run build    # tạo thư mục dist/
npm start        # chạy bản đã build tại http://localhost:4173
npm test         # kiểm tra đọc ghi DWG/DXF, khối 3D, bảng, layout (cần Node.js 22.18 trở lên)
```

`dist/` là web tĩnh, chép lên IIS, Nginx hay thư mục static của Spring Boot đều được.
IIS cần thêm MIME `.wasm` = `application/wasm`. Nên chạy qua HTTPS: khi đó nút Lưu ghi thẳng
vào file đã chọn, còn HTTP thường thì trình duyệt chỉ cho tải file về.

## Phần đã thêm so với MLightCAD

| Nhóm | Lệnh |
|---|---|
| File | `SAVE` (Ctrl+S), `SAVEAS`: DWG 2000, 2004, 2010, 2013, 2018 và DXF; tự động lưu nền khi bạn ngơi tay (mỗi phút, bản vẽ rất lớn thì thưa hơn, tối đa 4 phút) và khi rời tab, khôi phục ở màn hình bắt đầu |
| Vẽ | `TEXT` (DT), `TABLE` (TB), `TABLEDIT` (TE), `DONUT` (DO), `DIVIDE` (DIV), `MEASURE` (ME) |
| Sửa | `BREAK` (BR), `BREAKATPOINT`, `LENGTHEN` (LEN), `ALIGN` (AL), `MATCHPROP` (MA) |
| In, layout | `PLOT` (khổ A4 đến A0, tỉ lệ, khoanh vùng), `LAYOUT` (LO), `MVIEW` (MV) |
| Dọn dẹp | `OVERKILL` (OK), `PURGE` (PU) |
| Lịch sử (tab Manage) | `HISTORY` (HI) xem các phiên bản, `SAVEVERSION` (SV) tạo mốc có ghi chú, `COMPARE` so với file DWG/DXF khác |
| Khối 3D (tab 3D Tools) | xem mục Khối 3D bên dưới |
| Nhập liệu | Phím `F1` đến `F12`, truy bắt điểm, bắt điểm tạm thời: xem mục Bắt điểm bên dưới. Gõ `100,50` và `100<45` ngay tại con trỏ; gõ `All` khi các lệnh trên yêu cầu chọn đối tượng |

## Giao diện

Bố trí theo kiểu Ribbon của AutoCAD: dãy biểu tượng trên cùng, rồi các tab Home, Insert, Annotate, 3D Tools, View, Manage, Output.

Dãy biểu tượng ở góc trên bên trái, theo thứ tự như AutoCAD: Mới, Mở, Lưu, Lưu thành, In, Hoàn tác, Làm lại. Rê chuột vào để xem tên.
Chấm cam trên nút Lưu và dấu `*` sau tên bản vẽ nghĩa là còn thay đổi chưa lưu; khi đó bấm Mới hoặc Mở thì app hỏi có lưu không.

Phím `Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S`, `Ctrl+P`: mở, lưu, lưu thành, in. `Ctrl+1`: bảng Properties.
`Ctrl+N` do trình duyệt giữ, nên tạo bản vẽ mới bằng nút Mới hoặc lệnh `QNEW`.

Zoom hay kéo lạc mất bản vẽ thì bấm nút **Xem toàn bộ** ở góc phải thanh trên cùng, hoặc gõ `ZOOM` rồi chọn `Extents`.
Bản vẽ có nét lạc ở rất xa thì chọn `Smart`.

## Bắt điểm và các phím F

| Phím | Bật, tắt |
|---|---|
| `F1`, `F2` | Bảng phím tắt; xem lại dòng lệnh |
| `F3` | OSNAP, bắt điểm |
| `F7`, `F9` | Lưới; bước theo mắt lưới. Lệnh `SNAP` đặt khoảng cách chung (mặc định 10) |
| `F8` | Ortho, khoá ngang, dọc. Bật Ortho thì Polar tự tắt |
| `F10` | Polar: dính vào góc khi con trỏ tới gần, xa thì kéo tự do |
| `F11` | OTRACK, truy bắt điểm |
| `F12` | Ô nhập cạnh con trỏ |

Bấm được cả khi lệnh đang chạy. Lưới, bước lưới, bắt điểm và truy bắt điểm cũng có nút ở thanh trạng thái; app nhớ lựa chọn.
Chưa có `F4`, `F5`, `F6` như AutoCAD; `F5` vẫn là tải lại trang.

- **Truy bắt điểm**: khi lệnh đang hỏi điểm, dừng chuột trên một điểm bắt được khoảng 0,3 giây cho hiện dấu `+`, rồi rê ra theo phương ngang
  hoặc dọc (thêm các góc Polar nếu đang bật). Gõ một số là khoảng cách từ điểm đó. Dừng ở hai điểm thì bắt được chỗ hai đường gióng cắt nhau.
  Dừng lần nữa trên điểm đã có dấu `+` để bỏ.
- **Điểm giữa của hai điểm**: gõ `M2P` (hoặc `MTP`) khi lệnh đang hỏi điểm, rồi chỉ hai điểm.
- **Bắt điểm cho một lần bấm**: gõ `END`, `MID`, `INT`, `CEN`, `QUA`, `PER`, `TAN`, `NEA`, `INS`, `NOD`, `NON`, hoặc giữ Shift rồi bấm chuột phải để chọn.
  `PER` và `TAN` cần có điểm trước đó.
- Rê chuột theo hướng Ortho, Polar hay đường gióng rồi gõ một số là chiều dài.

## Tự ghi vào file

Mặc định app chỉ tự lưu bản dự phòng trong trình duyệt. Bật **Tự ghi vào file** ở thanh trên cùng thì sau lần Lưu đầu tiên,
thay đổi được ghi tiếp vào chính file đó, khoảng mỗi phút lúc bạn ngơi tay và khi rời tab. Cần Chrome hoặc Edge, chạy qua
`localhost` hoặc HTTPS.

- Mỗi lần mở lại bản vẽ phải bấm Lưu một lần để chọn file. Lựa chọn bật hay tắt thì được nhớ.
- App tạm dừng và báo, không ghi đè, khi: file bị chương trình khác sửa, bị khoá, bị xoá, hoặc bản DWG tạo ra thiếu đối tượng.
  Bấm Lưu thành công thì tự ghi chạy tiếp.
- Các lần tự ghi chỉ vào lịch sử tối đa 15 phút một bản. Bấm Lưu thì luôn vào lịch sử.

## Xuất file

- DWG, DXF: `SAVEAS`. **File → Export to DXF** (`CDXF`) tải thêm một bản DXF, không tính là đã lưu.
- In ra máy in hoặc PDF: `PLOT` (Ctrl+P), chọn ở ô "In ra". Trang web không đọc được danh sách máy in, nên máy in được chọn ở hộp thoại in của trình duyệt. Ở đó chọn đúng khổ giấy và tỉ lệ 100% thì bản in mới đúng tỉ lệ.
- Ảnh: `PNGOUT`, `JPGOUT`, `BMPOUT`. SVG: `CSVG`. HTML xem được trong trình duyệt: `CHTML`.
- PDF và SVG bỏ qua layer đang tắt, đóng băng hoặc không in. Tên file lấy theo tên bản vẽ đã lưu.
- SVG và ảnh giữ màu nền đang dùng trên màn hình (đổi bằng `SWITCHBG`). SVG chỉ gồm phần Model.
- `src/commands/exports.ts` sửa lỗi của bộ xuất trong MLightCAD 1.9.0; khi nâng cấp thư viện cần xem lại file này.

## Khối 3D

| Nhóm | Lệnh |
|---|---|
| Khối cơ bản | `BOX`, `CYLINDER` (CYL), `CONE`, `SPHERE` (SPH), `TORUS` (TOR), `WEDGE` (WE), `PYRAMID` (PYR) |
| Dựng từ hình 2D | `EXTRUDE` (EXT, có vát), `REVOLVE` (REV), `SWEEP` (SW), `LOFT` |
| Ghép, cắt | `UNION` (UNI), `SUBTRACT` (SU), `INTERSECT` (IN), `SLICE` (SL) |
| Sửa | `PRESSPULL`, `FILLETEDGE` (FE), `CHAMFEREDGE` (CHE), `SOLIDSHELL` (SHELL), `3DMOVE` (3M), `3DROTATE` (3R), `3DMIRROR`, `3DSCALE` (3S) phóng khác nhau theo X, Y, Z |
| Ra bản vẽ 2D | `FLATSHOT` (FSHOT): hình đứng, bằng, cạnh, phối cảnh hoặc hướng đang nhìn; nét khuất nằm riêng ở layer `3D-Hidden` |
| Đo | `MASSPROP`: thể tích, diện tích, trọng tâm, kích thước |
| Xem | `VIEWTOP`, `VIEWFRONT`, `VIEWRIGHT`, `VIEWSE` (ISO), `3DVIEW`, `3DORBIT`, `SHADETOGGLE` (SHD) tô bóng hay chỉ hiện nét |

- Khối được lưu thành `3DSOLID` thật trong DWG và DXF, đọc lại sửa tiếp được, không phải lưới tam giác.
- Điểm gõ được cả cao độ: `10,20,30` hoặc `@0,0,50`. Khi nhìn nghiêng, bắt điểm nhận đúng cao độ của góc khối.
- Khối nằm theo hệ trục đang dùng (UCS). `EXTRUDE` giá trị âm thì đùn xuống dưới.
- Chọn cạnh thì bấm lên cạnh, chọn mặt thì bấm vào giữa mặt, rồi Enter để xong.
- `PRESSPULL` bấm vào thành lỗ hay thân trục thì đổi được bán kính; gõ `Diameter` để nhập đường kính mới.
- `LOFT` có lỗ: ở mỗi mặt cắt, chọn cả viền ngoài lẫn đường của lỗ rồi mới Enter. Các mặt cắt phải có số lỗ bằng nhau.
- `FLATSHOT` vẽ hình tại thời điểm chạy. Sửa khối sau đó thì hình không tự đổi, cần chạy lại.
- Lần dùng đầu tiên tải bộ dựng khối, khoảng 7 MB. File này đã nén sẵn khi build, không cần cấu hình máy chủ.

## Lịch sử và so sánh

- Mỗi lần mở file, lưu file hoặc bấm Tạo mốc sẽ ghi một bản. Nội dung không đổi thì không ghi trùng.
- Lịch sử gắn với tên file (không phân biệt DWG hay DXF) và nằm trong IndexedDB của trình duyệt.
  Xoá dữ liệu trình duyệt là mất lịch sử; đổi máy hoặc đổi trình duyệt thì không thấy.
- Hai file khác nhau nhưng trùng tên sẽ chung một lịch sử.
- Mỗi bản vẽ giữ 40 bản không ghi chú gần nhất. Bản có ghi chú không tự xoá.
- File gốc được cất nguyên từng byte mỗi khi mở, tải lại ở cuối bảng Lịch sử. Mỗi bản vẽ giữ bản cũ nhất
  và 2 bản mới nhất, tổng cộng tối đa 20 file.
- Trang so sánh chạy trong iframe `compare.html`. Nếu đặt sau Spring Security, cần cho phép
  `X-Frame-Options: SAMEORIGIN` (mặc định là DENY).

## Giới hạn đã biết

- Sau khi mở file và sau khi lưu DWG, app đếm lại đối tượng theo loại và báo nếu thiếu. Phép đếm không thấy được
  thay đổi bên trong một đối tượng, và không biết thứ mà bộ đọc DWG bỏ qua ngay từ đầu. Vẫn nên giữ file gốc.
- `TABLE` tạo đối tượng TABLE thật. Bảng thành block (nét và chữ) trong hai trường hợp: lưu DWG 2000, hoặc bảng đã
  bị `SCALE`, `MIRROR`. `TABLEDIT` không sửa bảng có ô gộp (trừ hàng tên bảng), ô chứa block, field hay chữ định dạng.
- `LAYOUT` Undo được. Undo việc xoá layout thì layout trở lại nhưng màn hình vẫn ở Model.
- Khối 3D: đã đọc, ghi lại bằng chính bộ đọc của app và nhân OpenCascade, **chưa mở thử bằng AutoCAD**. Trước khi
  dùng cho việc chính thức, hãy lưu một file mẫu và mở bằng AutoCAD, chạy `AUDIT`.
- Khối 3D có sẵn trong file mà mang kiểu mặt hiếm gặp thì không sửa được. Dữ liệu gốc của nó được giữ nguyên nếu bạn
  không di chuyển khối và lưu cùng nhóm đời (2000 đến 2010, hoặc 2013 trở lên); ngoài ra có thể không lưu được.
  `PRESSPULL` chỉ đổi bán kính của mặt trụ, nón, cầu tròn đủ vòng và kết thúc ở mặt phẳng, không áp dụng cho góc bo hay mặt cong tự do.
- Chưa có: mặt và lưới tự do (surface, mesh), lịch sử tham số của khối.
- Chưa có: ràng buộc tham số, AutoLISP, dynamic block, nhiều người cùng sửa.
- Tab AI chỉ hoạt động khi tự cấu hình mô hình. Trước khi gửi tới máy chủ ngoài mạng nội bộ, app hỏi lại, và nhớ
  câu đồng ý tới khi đóng tab. Mô hình chạy trong máy hoặc mạng nội bộ thì không hỏi.

## Quy tắc cho Agents

- Tab **AI → Agent Rules** (`AGENTRULES`): nạp file `.md` hoặc `.txt`, bật tắt từng file. Agents đọc các quy tắc đang bật trước khi trả lời hoặc vẽ.
- Quy tắc chỉ lưu trong trình duyệt. Mô hình nằm ngoài mạng nội bộ thì app nêu tên các quy tắc sẽ gửi kèm và hỏi trước.
- Tối đa 60.000 ký tự một file. Thư mục `agent-rules/` không đưa lên git vì có thể chứa thông tin nội bộ.

## Phông chữ

Mặc định app lấy phông SHX từ kho công khai của MLightCAD qua jsDelivr. Nếu mạng chặn, app dùng
Liberation Sans đi kèm (đủ tiếng Việt), nên chữ có thể khác nét so với AutoCAD.
Muốn dùng kho nội bộ: đặt `VITE_CAD_DATA_URL` trong `.env` trỏ tới thư mục có `fonts/fonts.json`
và `templates/acadiso.dxf`, rồi build lại.

## Cấu trúc

```
src/commands/   các lệnh mới; thêm lệnh thì khai báo trong register.ts, thêm nút thì khai báo trong ribbon.ts
src/solid/      khối 3D: đọc ghi ACIS, nhân OpenCascade chạy ở luồng khác, hiển thị
src/io/         mở, lưu, DWG, tự động lưu; exportDxf.ts dựa vào hàm nội bộ của data-model 1.17.0
src/ui/         thanh trên cùng, màn hình bắt đầu, hộp thoại
src/perf/       chống đứng máy: chạy tiếp khi tab ẩn, tự vẽ lại khi card đồ hoạ nối lại
src/compare/    trang so sánh hai bản vẽ
src/ai/         quy tắc cho Agents, và hỏi trước khi gửi bản vẽ cho AI bên ngoài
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
