# Thành phần bên thứ ba

| Thành phần | Giấy phép | Dùng cho |
|---|---|---|
| [MLightCAD](https://github.com/mlightcad/mlightcad) 1.9.0 | MIT | Lõi CAD, ribbon, vẽ, sửa, in PDF, so sánh bản vẽ |
| [acadrust](https://github.com/hakanaktt/acadrust) 0.6.9 | MPL-2.0 | Đọc và ghi DWG (`src/dwgio`, mã cầu nối ở `native/dwgio`) |
| [replicad-opencascadejs](https://github.com/sgenoud/replicad) 1.2.1 ([OpenCascade](https://dev.opencascade.org)) | LGPL-2.1 | Nhân dựng khối 3D (`src/solid`), nằm ở file `solid-kernel.wasm-*.gz` riêng |
| Vue, Element Plus, three.js, Vite | MIT | Giao diện, hiển thị, build |
| Liberation Sans | SIL OFL 1.1 | Phông dự phòng khi không tải được kho phông |

`acadrust` được dùng nguyên bản, không sửa. Theo MPL-2.0, nếu sau này bạn sửa mã của `acadrust`
và phân phối app ra ngoài thì phải công bố phần sửa đó. Mã riêng của app không bị ràng buộc.

OpenCascade cũng được dùng nguyên bản. Theo LGPL-2.1, khi phân phối app ra ngoài thì phải giữ thông báo này kèm
nội dung giấy phép, và để người nhận thay được thư viện bằng bản khác. File `solid-kernel.wasm-*.gz` riêng trong
`dist/assets` (bản gốc nén gzip) đáp ứng việc thay thế. Mã riêng của app không phải công bố. Dùng nội bộ thì không phát sinh nghĩa vụ này.

App không chứa LibreDWG hay thành phần GPL nào.
