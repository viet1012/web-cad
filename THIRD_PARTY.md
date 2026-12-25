# Thành phần bên thứ ba

| Thành phần | Giấy phép | Dùng cho |
|---|---|---|
| [MLightCAD](https://github.com/mlightcad/mlightcad) 1.9.0 | MIT | Lõi CAD, ribbon, vẽ, sửa, in PDF, so sánh bản vẽ |
| [acadrust](https://github.com/hakanaktt/acadrust) 0.6.9 | MPL-2.0 | Đọc và ghi DWG (`src/dwgio`, mã cầu nối ở `native/dwgio`) |
| Vue, Element Plus, three.js, Vite | MIT | Giao diện, hiển thị, build |
| Liberation Sans | SIL OFL 1.1 | Phông dự phòng khi không tải được kho phông |

`acadrust` được dùng nguyên bản, không sửa. Theo MPL-2.0, nếu sau này bạn sửa mã của `acadrust`
và phân phối app ra ngoài thì phải công bố phần sửa đó. Mã riêng của app không bị ràng buộc.

App không chứa LibreDWG hay thành phần GPL nào.
