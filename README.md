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
| Lệnh AutoCAD quen dùng khác | xem mục Lệnh quen thuộc bên dưới |
| Lịch sử (tab Manage) | `HISTORY` (HI) xem các phiên bản, `SAVEVERSION` (SV) tạo mốc có ghi chú, `COMPARE` so với file DWG/DXF khác |
| Khối 3D (tab 3D Tools) | xem mục Khối 3D bên dưới |
| Nhập liệu | Phím `F1` đến `F12`, truy bắt điểm, bắt điểm tạm thời: xem mục Bắt điểm bên dưới. Gõ `100,50` và `100<45` ngay tại con trỏ; gõ `All` khi các lệnh trên yêu cầu chọn đối tượng |

## Giao diện

Bố trí theo kiểu Ribbon của AutoCAD: dãy biểu tượng trên cùng, rồi các tab Home, Insert, Annotate, 3D Tools, View, Manage, Output.

Dãy biểu tượng ở góc trên bên trái, theo thứ tự như AutoCAD: Mới, Mở, Lưu, Lưu thành, In, Hoàn tác, Làm lại. Rê chuột vào để xem tên.
Chấm cam trên nút Lưu và dấu `*` sau tên bản vẽ nghĩa là còn thay đổi chưa lưu; khi đó bấm Mới hoặc Mở thì app hỏi có lưu không.

Phím `Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S`, `Ctrl+P`: mở, lưu, lưu thành, in. Bấm một lần: bảng thuộc tính nhỏ. `Ctrl+1` hoặc bấm đúp vào đường, vòng tròn…: bảng Properties. `Ctrl+A`: chọn tất cả. `Esc`: huỷ lệnh, thoát chế độ bàn tay (Pan).
`Ctrl+N` do trình duyệt giữ, nên tạo bản vẽ mới bằng nút Mới hoặc lệnh `QNEW`.

Chuột như AutoCAD: lăn để zoom, giữ nút giữa (hoặc `Ctrl` + nút giữa) để kéo bản vẽ, `Shift` + nút giữa để xoay 3D.
Lỡ xoay nghiêng bản vẽ 2D thì gõ `PLAN` để nhìn thẳng lại.

Chọn đối tượng rồi bấm vào một chấm xanh (grip): đối tượng đi theo con trỏ, bấm lần nữa để đặt, `Esc` để bỏ. Bắt điểm, Ortho và gõ khoảng cách
dùng được trong lúc đó. Giữ chuột kéo rồi thả cũng được. Muốn chấm to hay nhỏ hơn thì gõ `GRIPSIZE` (mặc định 5).

Zoom hay kéo lạc mất bản vẽ thì bấm nút **Xem toàn bộ** ở góc phải thanh trên cùng, hoặc gõ `ZOOM` rồi chọn `Extents`.
Bản vẽ có nét lạc ở rất xa thì chọn `Smart`.

## Lệnh quen thuộc

| Nhóm | Lệnh |
|---|---|
| Polyline, vùng | `PEDIT` (PE), `SPLINEDIT` (SPE) sửa đường cong, `REGION` (REG), `REVERSE`, `BOUNDARY` (BO), `3DPOLY` (3P), `SOLID` (SO), `WIPEOUT`, `BLEND`, `HATCHEDIT` (HE) sửa mặt cắt |
| Chú dẫn | `MLEADERALIGN` (MLA) xếp thẳng hàng các chú dẫn |
| Kích thước | `DIM`, `QDIM`, `DIMSPACE`, `DIMBREAK` ngắt nét, `DIMTEDIT` (DIMTED) dời và xoay chữ, `DIMCENTER` (CM), `CENTERLINE` (CL), `TOLERANCE` (TOL) |
| Chữ | `TEXTEDIT` (ED), `TCASE`, `SCALETEXT`, `JUSTIFYTEXT` (TJUST), `TEXTALIGN` (TA), `TCOUNT` đánh số |
| Layer | `LAYMCUR`, `LAYMCH`, `COPYTOLAYER`, `LAYMRG`, `SETBYLAYER`, `LAYERSTATE` (LAS) lưu và khôi phục trạng thái layer |
| Block | `WBLOCK` (W) ghi ra file, `BURST` phá block giữ chữ, `NCOPY`, `COUNT`, `DATAEXTRACTION` (DX) xuất bảng CSV |
| Tra cứu | `LIST` (LI), `ID`, `CAL` (QC) |
| Chọn, sắp xếp | `SELECTALL` (Ctrl+A), `SELECTSIMILAR`, `ISOLATEOBJECTS`, `DRAWORDER` (DR), `RENAME` (REN), `FLATTEN` |
| Biến | `LTSCALE` (LTS), `PDMODE`, `PDSIZE` |

- `HATCH` và `BOUNDARY` chỉ một điểm bên trong là nhận được vùng, kể cả khi các nét cắt chéo nhau chứ không nối đầu. Vùng còn hở thì không nhận.
- `HATCHEDIT` đổi mẫu, tỉ lệ và góc của một hay nhiều mặt cắt cùng lúc; bấm đúp vào mặt cắt cũng mở được. Muốn đổi đường bao thì kéo grip.
- `DIMBREAK` nhớ vật cản: sửa kích thước thì chỗ ngắt tính lại theo. Chỉ dời riêng vật cản thì phải chạy lại lệnh. Chỗ ngắt lưu theo cách riêng của S-CAD: file mở bằng AutoCAD vẫn thấy nét ngắt, nhưng có thể mất khi sửa kích thước đó trong AutoCAD.
- `DIMBREAK` và `DIMTEDIT` vẽ lại kích thước theo cách của S-CAD, nên kích thước lấy từ file AutoCAD có thể đổi dáng đôi chút.
- `REGION` thay các đường kín bằng vùng; đầu các nét phải chạm nhau. `UNION`, `SUBTRACT`, `INTERSECT` dùng được cho vùng nằm cùng mặt phẳng, `MASSPROP` cho diện tích, chu vi, trọng tâm và mô men quán tính. `EXPLODE` trả vùng về các nét.
- `SPLINEDIT`: đóng/mở, nối với đường khác, sửa điểm điều khiển (Edit) hoặc điểm đi qua (Fit), đổi thành polyline. Điểm đi qua chỉ còn trong lần vẽ đó; file lưu rồi mở lại thì chỉ sửa được điểm điều khiển.
- `LAYERSTATE` cất các bộ trong file, nhưng AutoCAD không thấy các bộ này vì cách ghi của nó không được công bố. Bộ tạo trong AutoCAD chỉ hiện tên và được giữ nguyên khi lưu.
- `LAYMRG` xoá layer cũ sau khi hỏi lại. `RENAME` đổi được layer, block, kiểu chữ, kiểu kích thước.
- `WIPEOUT` chỉ có dạng chữ nhật. `PEDIT` không có Spline và sửa từng đỉnh; muốn dời đỉnh thì kéo grip.
- Ký hiệu của `TOLERANCE` dùng phông `gdt`, tải từ kho phông trên mạng. Máy không có mạng thì có thể không hiện đúng ký hiệu.

## Thuộc tính nhanh

Bấm một lần vào đối tượng thì hiện bảng nhỏ cạnh con trỏ: layer, màu, kiểu nét và số đo chính (dài, đường kính, diện tích, nội dung chữ…).

- Ô có khung thì sửa được ngay: Enter để ghi, `Esc` để bỏ, Undo một lần là về như cũ. Chọn nhiều đối tượng thì sửa chung một lượt.
- Bật, tắt bằng nút ở thanh trạng thái, `Ctrl+Shift+P` hoặc lệnh `QPMODE` (QP); app nhớ lựa chọn. Firefox giữ phím này cho cửa sổ riêng tư.
- Nút `×` chỉ ẩn cho lần chọn đó. Kéo thanh tiêu đề thì những lần sau bảng hiện ở chỗ mới, tới khi tải lại trang.
- Bảng tự ẩn khi đang chạy lệnh, hoặc khi đã mở bảng Properties, Soát chữ hay Bản sửa.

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
- **Điểm cách một điểm khác**: gõ `FROM`, chỉ điểm gốc, rồi gõ `@x,y` hoặc rê hướng và gõ khoảng cách.
- **Lấy riêng từng toạ độ** (point filters): gõ `.X`, `.Y`, `.Z`, `.XY`, `.XZ` hoặc `.YZ`, chỉ điểm để lấy các trục đó, rồi chỉ điểm cho các trục còn lại.
  Còn thiếu một trục thì gõ thẳng con số của trục đó.
- **Bắt điểm cho một lần bấm**: gõ `END`, `MID`, `INT`, `CEN`, `QUA`, `PER`, `TAN`, `NEA`, `INS`, `NOD`, `NON`, hoặc chọn trong menu.
  `PER` và `TAN` cần có điểm trước đó.
- **Shift + chuột phải** mở menu có đủ các mục trên. Chưa chạy lệnh nào thì menu vẫn mở nhưng các mục bị mờ.
- Rê chuột theo hướng Ortho, Polar hay đường gióng rồi gõ một số là chiều dài.

## Tự ghi vào file

Mặc định app chỉ tự lưu bản dự phòng trong trình duyệt. Bật **Tự ghi vào file** ở thanh trên cùng thì sau lần Lưu đầu tiên,
thay đổi được ghi tiếp vào chính file đó, khoảng mỗi phút lúc bạn ngơi tay và khi rời tab. Cần Chrome hoặc Edge, chạy qua
`localhost` hoặc HTTPS.

- Mỗi lần mở lại bản vẽ phải bấm Lưu một lần để chọn file. Lựa chọn bật hay tắt thì được nhớ.
- App tạm dừng và báo, không ghi đè, khi: file bị chương trình khác sửa, bị khoá, bị xoá, hoặc bản DWG tạo ra thiếu đối tượng.
  Bấm Lưu thành công thì tự ghi chạy tiếp.
- Các lần tự ghi chỉ vào lịch sử tối đa 15 phút một bản. Bấm Lưu thì luôn vào lịch sử.

## Mở PDF và ảnh scan

Nút **Mở file** nhận thêm PDF, TIF, PNG, JPG, BMP. Việc chuyển thành bản vẽ do **pdf2cad** (dự án Python riêng) làm: dò nét, đọc chữ,
tính tỷ lệ theo số kích thước. Trình duyệt không chạy được Python nên pdf2cad phải chạy như một dịch vụ:

1. Trong thư mục pdf2cad, chạy `run_server.bat local` (lần đầu tự cài thư viện). Bỏ chữ `local` nếu muốn máy khác trong mạng dùng chung.
2. Trong S-CAD, chọn file rồi bấm **Chuyển**. File nhiều trang thì hiện danh sách để chọn trang; mở lại đúng file đó thì không phải chuyển lần nữa.

- Dịch vụ nằm ở máy khác: đặt `PDF2CAD_URL=http://<địa chỉ máy>:5020` trong `.env` rồi chạy lại `npm run dev` hoặc `npm start`. Mặc định là `http://127.0.0.1:5020`.
- `npm run dev` và `npm start` tự chuyển tiếp `/pdf2cad/api/` và `/pdf2cad/fonts/` sang dịch vụ. Đặt app trên IIS, Nginx, Spring Boot thì phải tự cấu hình chuyển tiếp như vậy.
- Chuyển xong hoặc bấm Dừng thì app xoá file và kết quả khỏi dịch vụ. Tên file vẫn còn trong nhật ký truy cập của pdf2cad.
- Bản vừa chuyển tính là **chưa lưu**.
- Font chữ của bản chuyển lấy từ pdf2cad trong lần mở app đầu tiên rồi giữ trong trình duyệt, không nằm trong mã nguồn của app. Chưa lấy được font (pdf2cad chưa chạy hoặc là bản cũ) thì chữ hiện bằng font thay thế, rộng hơn nên có thể đè nhau; nội dung chữ vẫn đúng.
- Mở DXF, DWG do pdf2cad chuyển trước ngày 31/12/2026 thì app nhắc chuyển lại từ file gốc, vì bản cũ hay thiếu nét và sai chữ. App nhận theo ngày tạo ghi trong file (mốc nằm ở `src/io/converted.ts`), nên máy chủ pdf2cad chưa cập nhật mà chuyển sau ngày đó thì không nhận ra được.
- Chữ trên bản scan do máy đọc nên có thể sai. Mở xong là hiện bảng **Soát chữ máy đọc** (mở lại bằng `CHECKTEXT`, `CT`, hoặc Manage → Check scanned text):
  - Mỗi chữ có ảnh gốc cắt đúng chỗ. Enter là xác nhận hoặc lưu chữ vừa sửa rồi sang chữ kế, ↑ ↓ để chuyển, Undo để làm lại.
  - Hàng lỗ tròn hay bị đọc nhầm thành `0000`. Chọn một dòng như vậy thì có nút xoá cả loạt, Undo một lần là lấy lại đủ.
  - Mục **Nghi ngờ** là chữ máy đọc không chắc hoặc có số lệch với hình (layer `TEXT_CHECK`). Mục **Các số còn lại** là số máy cho là đúng, vẫn nên xem qua.
  - Chữ đã soát chuyển sang layer `TEXT_OCR` và được đánh dấu trong bản vẽ, lưu DWG hay DXF rồi mở lại thì soát tiếp từ chỗ dừng. File đã chuyển từ trước mà còn chữ nghi ngờ thì lúc mở app sẽ nhắc.
  - Ảnh gốc chỉ giữ trong trình duyệt đã chuyển file, tối đa 15 bản gần nhất, tìm theo tên file. Máy khác mở bản vẽ thì vẫn soát được nhưng không có ảnh.
  - Mục **Nét sót** liệt kê chỗ trên giấy có nét mà bản vẽ thiếu, dấu mộc tròn thì bỏ qua. Vẽ bù xong thì dòng đó tự hết.
- Số ô 1, 2, 3… ở viền tờ giấy không phải kích thước nên không có trong danh sách soát.
- Ảnh gốc nằm mờ ngay dưới bản vẽ, nét còn thiếu có màu cam. Chữ đọc chắc thì ẩn phần ảnh bên dưới cho khỏi chồng chữ. Bật tắt bằng `SCANIMAGE` (`SI`).
- Mở bản vừa chuyển thì app tự dọn nét: đường tròn, cung, đường tâm, nét khuất bị vỡ thành từng đoạn được dựng lại thành một đối tượng, nét trùng thì bỏ.
  Undo một lần là về như cũ. Bản đã chuyển từ trước thì chạy `CLEANSCAN` (`CLS`).
- File TIFF khổ A quét ở 150 đến 600 dpi mà ghi nhầm 72 hay 96 dpi thì app sửa lại trước khi gửi, để bản vẽ đúng khổ giấy.
- "Xoá dấu mộc" có thể xoá nhầm chữ trong bảng nếu mã hàng chứa chữ giống dấu mộc. Thấy cả một vùng ở mục **Nét sót** thì chuyển lại và bỏ chọn ô này.
- Dịch vụ chưa chạy: PDF xuất từ phần mềm CAD vẫn mở được bằng **Mở không cần dịch vụ** (bộ đọc PDF của thư viện, chạy ngay trong trình duyệt,
  cần Chrome hoặc Edge đời mới). Bản scan thì không.
- File `.dft`, `.top`, `.sldprt`, `.ipt` là định dạng riêng, phải mở bằng phần mềm gốc rồi xuất ra DWG, DXF hoặc PDF.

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
- Agents trả lời xong mà bản vẽ có đổi thì app tự ghi một mốc, ghi chú bằng câu người dùng đã gõ. Mốc này giữ 40 bản gần nhất, tính riêng với các bản khác;
  bấm **Ghi chú** để sửa lại ghi chú thì mốc đó không tự xoá nữa.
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
- Kích thước độ dài cung (`DIMARC`) lưu DWG thì thành kích thước thẳng; hình vẫn hiện đúng cho tới khi sửa nó. Lưu DXF thì không sao.
- `LAYOUT` Undo được. Undo việc xoá layout thì layout trở lại nhưng màn hình vẫn ở Model.
- Khối 3D: đã đọc, ghi lại bằng chính bộ đọc của app và nhân OpenCascade, **chưa mở thử bằng AutoCAD**. Trước khi
  dùng cho việc chính thức, hãy lưu một file mẫu và mở bằng AutoCAD, chạy `AUDIT`.
- Khối 3D có sẵn trong file mà mang kiểu mặt hiếm gặp thì không sửa được. Dữ liệu gốc của nó được giữ nguyên nếu bạn
  không di chuyển khối và lưu cùng nhóm đời (2000 đến 2010, hoặc 2013 trở lên); ngoài ra có thể không lưu được.
  `PRESSPULL` chỉ đổi bán kính của mặt trụ, nón, cầu tròn đủ vòng và kết thúc ở mặt phẳng, không áp dụng cho góc bo hay mặt cong tự do.
- Chưa có: mặt và lưới tự do (surface, mesh), lịch sử tham số của khối.
- Chưa có: ràng buộc tham số, AutoLISP, tạo dynamic block, field, Sheet Set, nhiều người cùng sửa.
- Tab AI chỉ hoạt động khi đã có mô hình, xem mục "Mô hình AI". Trước khi gửi tới máy chủ ngoài mạng nội bộ, app hỏi lại, và nhớ
  câu đồng ý tới khi đóng tab. Mô hình chạy trong máy hoặc mạng nội bộ thì không hỏi.

## Mô hình AI

Mỗi người có thể tự nhập ở **AI → Model Settings**. Muốn khai báo sẵn cho mọi người thì đặt trong `.env` rồi chạy lại
hoặc build lại, ví dụ với LM Studio:

```
VITE_AI_URL=http://<địa chỉ máy>:1234/v1
VITE_AI_MODEL=openai/gpt-oss-20b
VITE_AI_CONTEXT=32768
```

- Trong LM Studio: bật **Enable CORS** ở phần cài đặt máy chủ, nếu không trình duyệt chặn; và nạp mô hình với
  **Context Length** từ 32768. Hướng dẫn và mô tả công cụ gửi kèm mỗi câu hỏi dài khoảng 40.000 ký tự, chưa tính file quy tắc.
- Agents nhận sẵn mọi chữ trên bản vẽ đang mở (kể cả trong block), xếp theo hàng kèm toạ độ. Bản vẽ có trên 12.000 ký tự
  thì Agents phải tự tìm theo từ khoá. Bảng có ô gộp có thể bị đọc nhầm hàng, cần đối chiếu lại.
- Mỗi cấu hình chỉ tự áp dụng một lần trên một trình duyệt, không ghi đè mô hình người dùng đã chọn.
- Giá trị trong `.env` nằm trong bản build, ai mở app cũng đọc được: không ghi khoá API vào đó.
- App mở qua HTTPS thì trình duyệt chặn máy chủ AI chạy HTTP, trừ `localhost`.

## Agents vẽ chi tiết

Agents có sẵn ba hàm vẽ trong [src/ai/draw](src/ai/draw): mô hình chỉ đọc câu hỏi ra kích thước, còn app dựng hình chiếu, nét khuất,
đường tâm, kích thước, dung sai, bảng tên rồi tự đo lại.

- **Chi tiết tròn**: trụ, ống, punch và pin có đầu, trục bậc, mặt bích. Ví dụ "vẽ punch L60, đầu Ø13 dày 5, thân Ø10, mũi Ø6 dài 19, R10".
- **Tấm có lỗ**: "vẽ tấm 200x120x20, 4 lỗ Ø11 cách mép 20, ren M8 sâu 15 ở giữa".
- **Theo mã sản phẩm**: đặt bảng `.json` vào `agent-rules/` hoặc nạp ở **AI → Agent Rules**, rồi gõ mã và kích thước. App tra bảng, tự chọn dung sai, cảnh báo khi kích
  thước ngoài bảng. Mô hình không nhìn thấy số trong bảng. Dạng file: xem `Product` trong [product.ts](src/ai/draw/product.ts), giống
  `template.json` của công cụ chuyển PDF sang CAD.
- Thiếu kích thước thì Agents hỏi lại, không tự đặt. Chi tiết mới nằm cạnh phần đã có, `Ctrl+Z` một lần là gỡ hết.
- Chưa có: khung tên công ty, mặt cắt tô vật liệu, đoạn côn, mũi punch định hình (chữ nhật, ô van). Các hình này Agents phải tự vẽ từng nét, kém chắc chắn hơn.

## Bản sửa: so tờ gốc với tờ đã sửa

Đang mở tờ bản vẽ có ghi mã sản phẩm (và đã có bảng của mã đó) mà gõ "vẽ <mã> D30 d9 L120" thì app chép cả tờ sang một khung riêng bên phải,
thay hình cũ bằng hình đúng kích thước, đổi tên chi tiết và khoanh từng chỗ khác. **Tờ gốc không bị đụng tới.**

- **Màu dấu**: xanh là số theo bảng; cam là số ngoài bảng hoặc do người dùng tự đổi. Số trong vòng tròn trùng với số dòng ở bảng **Bản sửa** (tab Manage → Revised sheet).
- **Bảng Bản sửa**: ô trên cùng là tờ gốc, luôn nhìn cùng chỗ với màn hình chính. Bấm một dòng để tới chỗ đó, **Sửa** để đổi số, **Trả lại** để bỏ riêng chỗ đó.
- **Đổi thêm**: bấm thẳng vào số hoặc chữ trên bản sửa, hoặc gõ cho Agents "đổi độ đồng tâm thành 0.10", "đổi S45C thành SKD11". Mỗi lần đổi là một bước Undo.
- **Chốt bản sửa**: bỏ dấu, thêm một dòng vào bảng CORRECTIONS nếu còn chỗ, tải riêng tờ đã sửa ra DWG. Dòng "BẢN SỬA, CHƯA DUYỆT" được giữ vì con dấu, chữ ký trên tờ là của bản gốc.
- Hình luôn vẽ 1:1, khung tờ phóng theo chi tiết. Mỗi lần chỉ có một bản sửa chưa chốt; vẽ kích thước khác thì thay bản đó.
- App nhận ra hình cũ nhờ ký hiệu ØD, dung sai, khung dung sai hình học. Không nhận ra thì vẽ riêng bên cạnh như chi tiết thường.
  Chữ nằm trong block (khung tên dạng block) chưa đổi được.

## Quy tắc cho Agents

- Tab **AI → Agent Rules** (`AGENTRULES`): nạp file `.md`, `.txt` hoặc bảng sản phẩm `.json`, bật tắt từng file. Agents đọc các quy tắc đang bật trước khi trả lời hoặc vẽ.
- File dài mà chỉ dùng cho một loại sản phẩm thì thêm dòng `Từ khoá: punch, die, trọng lượng` ở đầu: app chỉ gửi file đó khi câu hỏi có
  một trong các từ này (gõ không dấu cũng được), nên câu khác trả lời nhanh hơn. Không có dòng này thì câu nào cũng gửi.
- File trong thư mục `agent-rules/` của dự án được nạp sẵn cho mọi người khi chạy `npm run dev` hoặc build. Sửa, thêm, bớt file ở đó là đủ,
  bản đã build thì phải build lại. **Ai mở được app cũng đọc được các file này**, nên chỉ đặt app trong mạng nội bộ.
- File nạp thêm trong hộp thoại chỉ lưu trong trình duyệt của người nạp. Mô hình nằm ngoài mạng nội bộ thì app nêu tên các quy tắc sẽ gửi kèm và hỏi trước.
- Tối đa 60.000 ký tự một file. Thư mục `agent-rules/` không đưa lên git vì có thể chứa thông tin nội bộ; chuyển sang máy khác thì chép tay thư mục này.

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
src/ai/         quy tắc và hàm vẽ cho Agents, hỏi trước khi gửi bản vẽ cho AI bên ngoài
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
