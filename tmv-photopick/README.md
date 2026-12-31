# TMV PhotoPick: xem, lọc và gắn metadata ảnh siêu nhanh (Windows + macOS)

> Sửa app hoặc trang web bằng công cụ khác (VS Code, Cursor, ChatGPT...): xem [BAO_TRI.md](BAO_TRI.md).

<img src="build/icon.png" width="128" alt="TMV PhotoPick">

**TMV PhotoPick** là phần mềm lọc ảnh (culling) và gắn metadata IPTC cho phóng viên ảnh, thợ chụp sự kiện, cưới và thể thao, theo kiểu quy trình của các phần mềm "photo culling" chuyên nghiệp:

**Nhập ảnh từ thẻ nhớ → Lướt & chọn ảnh → Gắn caption/keyword → Copy / mở bằng Lightroom, Photoshop**

## Tính năng

| Nhóm | Chi tiết |
|---|---|
| **Xem ảnh RAW tức thì** | Không giải mã RAW mà lấy ảnh JPEG preview nhúng sẵn trong file → lướt hàng nghìn ảnh rất nhanh. Tự xoay đúng chiều ảnh dọc. Thumbnail được tạo song song ở nền và lưu cache. |
| **Định dạng** | Video MP4 / MOV (xem, phát, chấm sao), JPEG, PNG, WebP, HEIC, TIFF, DNG, và RAW: Canon (CR2, CR3, CRW), Nikon (NEF, NRW), Sony (ARW, SR2), Fujifilm (RAF), Olympus/OM (ORF), Panasonic (RW2), Pentax (PEF), Leica, Hasselblad (3FR), Phase One (IIQ), Samsung (SRW)… |
| **✨ Phân tích tự động (AI)** | Bấm **Phân tích** (`Ctrl/Cmd+J`): trước tiên hiện **cảnh báo toàn màn hình** "Tính năng phù hợp với ảnh chân dung, độ chính xác chưa cao, còn nhiều thiếu sót", bấm **Đồng ý** mới vào phân tích. Tìm **ảnh trùng / chụp liên tiếp gần giống** và gợi ý tấm **đẹp nhất**, **ảnh mờ / rung**, **quá tối / cháy sáng**, **nhắm mắt** (chạy offline). Tuỳ chọn kiểm tra lại nhắm mắt bằng **Gemini** (khoá API của bạn, chỉ gửi ảnh cắt khuôn mặt). Kết quả chỉ là gợi ý. |
| **Đổi tên đúng thứ tự chụp** | Đổi tên hàng loạt, đánh số `{seq}` theo **thời gian chụp** (hoặc số file nối tiếp, thứ tự đang xem, tên file): số file máy ảnh quay vòng 9999 → 0001 vẫn đúng thứ tự. Đổi qua tên tạm trước nên đổi lại nhiều lần không bị thêm đuôi `-1`. Nhập ảnh từ thẻ cũng đánh số theo cách này. Sắp xếp lưới theo **Số file (nối tiếp 9999→0001)**. |
| **🗂 Sắp xếp bộ ảnh nhiều máy** | Thư mục tổng, mỗi thư mục con là 1 máy: chỉnh lệch giờ từng máy (ghi vào cả JPG và RAW), tách riêng Nhà Gái, gom mọi máy vào thư mục theo ngày chụp, đánh số liên tục `TMV_0001…` theo giờ chụp, dọn video (`File_Video`), file rác (`File_Rác`), ảnh thiếu cặp (`File_Lẻ`), đặt lại tên thư mục ngày; có xem trước, file log và **hoàn tác**. |
| **🔢 Lọc ảnh theo số khách chọn** | Dán danh sách số khách chọn (cả khoảng `200-205`), báo số không tìm thấy, copy / di chuyển ảnh (kèm RAW, .xmp) hoặc chọn trong lưới. |
| **RAW + JPEG** | Ô loại file: **Tất cả file** (mỗi file 1 ô, JPG đứng trước RAW cùng tên), **RAW + JPG gộp chung** (cặp cùng tên thành 1 ô), Chỉ RAW, Chỉ JPG, Định dạng khác. |
| **Bố cục thanh công cụ** | Đặt thanh công cụ ở trên, dưới, trái, phải; kiểu đầy đủ hoặc gọn chỉ biểu tượng (**Cài đặt → Giao diện** hoặc menu **Xem → Vị trí thanh công cụ**). Nút **⟳** cạnh ⚙ để kiểm tra bản cập nhật, có chấm đỏ khi có bản mới. |
| **🖥 Duyệt thư mục kiểu Bridge** | Màn hình **Máy tính** hiện ổ đĩa / thẻ nhớ kèm dung lượng trống (`src/main/places.js`), thư mục con hiện trong lưới kèm số ảnh và ảnh xem trước, thanh đường dẫn bấm được (dấu › xổ thư mục con), cột trái 2 tab **Yêu thích** (ghim thư mục: `settings.favorites`) / **Thư mục** (cây thư mục). Giao diện bo góc, nền mờ kiểu macOS. |
| **🔎 Bộ lọc kiểu Bridge** | Cột trái: loại file, sao, nhãn, ngày chụp, máy ảnh, ống kính, tiêu cự, ISO, khẩu độ, tốc độ, hướng ảnh, keywords, kèm số ảnh; cùng nhóm là HOẶC, khác nhóm là VÀ (`src/renderer/facets.js`). |
| **🗂 Tab thư mục & thanh địa chỉ** | Mỗi thư mục một tab (Ctrl/Cmd+N mở, Ctrl/Cmd+W đóng, Ctrl+Tab chuyển, kéo đổi thứ tự, chuột giữa vào thư mục bên trái để mở tab mới); đóng hết tab về trang chủ; tab được nhớ qua lần mở sau (`settings.tabs`). Thanh địa chỉ: dán đường dẫn + Enter (Ctrl/Cmd+L), nút ← → ↑ / Alt+mũi tên. |
| **Lọc sao & nhãn nhiều mức** | Trong Bộ lọc ở cột trái: tích một hoặc nhiều mức sao / màu nhãn cùng lúc. |
| **🐞 Báo lỗi** | Nút 🐞 trên thanh công cụ hoặc menu **Trợ giúp → Báo lỗi…**: mô tả lỗi, chụp màn hình app hoặc đính kèm tối đa 3 ảnh, kèm thông tin máy (tuỳ chọn). Báo lỗi lưu vào tab **Báo lỗi** của Google Sheet (ảnh vào thư mục Drive *TMV PhotoPick - Báo lỗi*), email cho admin, và xem / đổi trạng thái ở trang web **/admin → Báo lỗi**. Trên web báo lỗi tại `/baoloi` (không cần đăng nhập). |
| **⭐ Đánh giá & góp ý** | Menu **Trợ giúp → Đánh giá & góp ý** (cần đăng nhập Google): chấm sao, cảm nhận công khai trên trang web, góp ý riêng gửi về Sheet **Đánh giá** của Apps Script. Xong một bộ ảnh (xuất / copy / di chuyển ≥ 10 ảnh) app mời đánh giá một lần; đã đánh giá thì không hỏi lại. |
| **Giao diện màu** | 6 giao diện: Tối, Đen tuyền, Mũ Vàng, Xanh đêm, Xám trung tính (chuẩn để đánh giá màu ảnh), Sáng; cùng 8 màu nhấn có sẵn hoặc tự chọn màu bất kỳ (**Cài đặt**). |
| **Lọc ảnh (cull)** | Tag (`T`), chấm 0–5 sao (`0`–`5`), nhãn màu (`6`–`9`, `P`), chấm xong hiện to số sao ở giữa phía dưới màn hình và đứng yên ở ảnh đó (bật *Tự chuyển sang ảnh kế tiếp* trong Cài đặt nếu muốn). Lọc theo tag / số sao / nhãn / loại file / từ khoá; sắp xếp theo ngày chụp, tên, số sao… |
| **Loupe & So sánh** | `Space` xem ảnh lớn, lăn chuột để phóng to / thu nhỏ quanh con trỏ, `Z`, nút giữa hoặc nhấp chuột để zoom 100% và kéo để di chuyển; `H` histogram, `J` tô vùng cháy sáng (đỏ) / quá tối (xanh). `C` so sánh 2–4 ảnh cạnh nhau, **zoom và kéo đồng bộ** trên mọi ảnh. |
| **▣ Gom ảnh chụp liên tiếp** | Phím `B`: mỗi loạt ảnh cùng máy chụp cách nhau ≤ 0,5 / 1 / 2 / 5 giây chỉ hiện 1 ảnh (ảnh nhiều sao nhất), bấm số ▣ để mở cả loạt. |
| **▶ Trình chiếu** | `Ctrl/Cmd+Shift+P`: toàn màn hình, tự chuyển ảnh 1–30 giây, `Space` dừng, `+`/`−` tốc độ, vẫn chấm sao trong lúc chiếu; chọn nhiều ảnh thì chỉ chiếu các ảnh đó. |
| **↩ Hoàn tác** | `Ctrl/Cmd+Z` hoàn tác 50 thao tác gần nhất: sao, nhãn, tag, và **lấy lại ảnh vừa xoá** từ Thùng rác (Windows đọc `$Recycle.Bin`, macOS tìm trong `~/.Trash`). |
| **📈 Thống kê bộ ảnh** | `Ctrl/Cmd+Shift+K`: số ảnh / video, dung lượng, thời gian chụp, số ảnh theo giờ, máy, ống kính, tiêu cự, ISO, khẩu độ, sao, nhãn; cho cả thư mục, ảnh đang lọc hoặc ảnh đang chọn. |
| **Metadata IPTC/XMP** | Headline, Caption, Keywords, Title, Creator, Credit, Copyright, Source, Location, City, State, Country, Instructions. Sửa **nhiều ảnh cùng lúc**, lưu/áp dụng **mẫu (template)**, hỗ trợ tiếng Việt (IPTC UTF-8). |
| **Code Replacement** | Gõ `\23\` → tự thay bằng "Nguyễn Văn A". Dùng `\23#2\` cho cột thứ 2. File text phân tách bằng Tab (xem `examples/code-replacement-mau.txt`). |
| **Biến trong caption** | `{date}`, `{camera}`, `{lens}`, `{iso}`, `{name}`, `{seq:3}`… |
| **Nhập ảnh (Ingest)** | Tự nhận thẻ nhớ (thư mục DCIM), copy sang **thư mục chính + backup cùng lúc**, tạo thư mục con theo ngày chụp (`{YYYY}/{date}`), đổi tên theo mẫu (`{date}_{seq:4}`), bỏ qua ảnh đã nhập, gắn mẫu IPTC ngay khi nhập, kiểm tra dung lượng sau khi copy. |
| **Xuất JPEG** | Thu nhỏ ảnh (1024–4096 px hoặc giữ nguyên), chọn chất lượng, đổi tên theo mẫu, **đóng dấu logo PNG hoặc chữ** (9 vị trí, kích thước, độ đậm, có xem trước, nhớ mẫu), giữ nguyên caption/keyword/EXIF, để gửi tòa soạn hoặc đăng mạng xã hội (`Ctrl/Cmd+Shift+S`). |
| **Menu chuột phải** | Tag, chấm sao, nhãn màu, áp mẫu, **Copy ảnh** (dán thẳng vào Explorer / Finder bằng Ctrl/Cmd+V, kèm RAW và .xmp), **Copy tên ảnh**, trình chiếu, xuất, copy tới…, đổi tên, mở bằng app khác, copy đường dẫn, xoá. |
| **Thao tác file** | Copy / Di chuyển / Đổi tên hàng loạt theo mẫu (kèm file `.xmp`, `.wav` đi kèm), chuyển vào Thùng rác, kéo ảnh thả sang ứng dụng khác, mở bằng Photoshop/Lightroom (`Ctrl/Cmd+E`). |
| **Tethering** | Thư mục đang mở được theo dõi: ảnh mới chụp đổ về sẽ tự hiện ra. |

### Tương thích metadata

* **JPEG / TIFF / DNG**: ghi thẳng vào file (XMP + IPTC-IIM).
* **RAW**: ghi ra file sidecar `TênẢnh.xmp` cùng thư mục. **Không bao giờ sửa file RAW gốc.**
* Số sao (`xmp:Rating`) và nhãn màu (`xmp:Label`) đọc được trong **Lightroom, Bridge, Capture One**. Tag lưu ở `photomechanic:Tagged`, nên đọc được trong **Photo Mechanic**.
* Ngày sửa file được giữ nguyên khi ghi metadata.

## Tải về & cài đặt

Bộ cài được GitHub Actions build tự động (workflow `.github/workflows/tmv-photopick-build.yml`):

1. Vào tab **Actions** của repo → chọn **Build TMV PhotoPick (Windows + macOS)** → chọn lần chạy mới nhất.
2. Tải mục **Artifacts**:
   * `TMV-PhotoPick-Windows`: `TMV-PhotoPick-Setup-x.y.z.exe` (bộ cài) hoặc `TMV-PhotoPick-Portable-x.y.z.exe` (chạy luôn, không cần cài).
   * `TMV-PhotoPick-macOS`: `TMV-PhotoPick-x.y.z-mac-arm64.dmg` (Mac chip M1/M2/M3/M4) hoặc `…-mac-x64.dmg` (Mac Intel).
3. Muốn tạo bản phát hành chính thức: tăng `version` trong `package.json`, tạo tag `tmv-photopick-vX.Y.Z` (trùng số phiên bản) rồi push. File cài đặt được đính kèm vào trang **Releases**.

**Cài trên Windows bằng bộ cài:** chạy `TMV-PhotoPick-Setup-x.y.z.exe` → chọn thư mục → **Install**. Bộ cài tạo biểu tượng **TMV PhotoPick** ngoài Desktop và trong Start Menu, gỡ được trong *Settings → Apps*. Cài bản mới đè lên bản cũ thì cài đặt và mẫu IPTC vẫn được giữ.

### Tự thông báo bản cập nhật

Khi mở, app kiểm tra trang **Releases** của repo (mỗi 6 giờ một lần, cấu hình ở `package.json` → `tmvUpdateRepo`). Nếu có bản phát hành có tag `tmv-photopick-vX.Y.Z` mới hơn bản đang dùng, app hiện thông báo kèm ghi chú phát hành và nút **Tải về** (tự chọn đúng file cho Windows / Mac M-series / Mac Intel). Có thể tắt, hoặc bấm *Kiểm tra cập nhật ngay*, trong **Cài đặt**; hoặc vào menu **Trợ giúp → Kiểm tra cập nhật…**. Repo cần để chế độ public thì app mới đọc được trang Releases.

> **Lưu ý macOS:** bản build chưa được ký bằng chứng chỉ Apple Developer, nên lần đầu mở macOS sẽ báo "không thể xác minh nhà phát triển". Cách mở:
> chuột phải vào TMV PhotoPick trong thư mục Applications → **Open** → **Open**. Nếu macOS báo "app bị hỏng" hoặc không mở được, chạy 2 lệnh sau trong Terminal:
> ```
> xattr -cr "/Applications/TMV PhotoPick.app"
> codesign --force --deep -s - "/Applications/TMV PhotoPick.app"
> ```
>
> **Lưu ý Windows:** SmartScreen có thể cảnh báo vì file chưa ký số → bấm **More info → Run anyway**.

## Phím tắt chính

| Phím | Chức năng |
|---|---|
| `←` `→` `↑` `↓` (+`Shift`) | Di chuyển / chọn nhiều |
| `Space` / `Enter` / nhấp đúp | Xem ảnh lớn |
| `T` | Tag / bỏ tag |
| `1`–`5`, `0` | Chấm sao / xoá sao |
| `6` `7` `8` `9` `P` | Nhãn Đỏ / Vàng / Xanh lá / Xanh dương / Tím |
| `C` | So sánh ảnh (zoom đồng bộ) |
| `H` / `J` | Ảnh lớn: histogram / tô vùng cháy sáng, quá tối |
| `B` | Gom ảnh chụp liên tiếp |
| `Delete` | Chuyển vào Thùng rác |
| `Ctrl/Cmd+Z` | Hoàn tác (sao, nhãn, tag, xoá ảnh) |
| `Ctrl/Cmd+C` | Copy ảnh, dán vào Explorer / Finder bằng Ctrl/Cmd+V |
| `Ctrl/Cmd+S` | Lưu metadata |
| `Ctrl/Cmd+T` | Áp dụng mẫu IPTC |
| `Ctrl/Cmd+J` | Phân tích tự động (trùng / mờ / nhắm mắt / phơi sáng) |
| `Ctrl/Cmd+G` | Nhập ảnh từ thẻ nhớ |
| `Ctrl/Cmd+Shift+T` | Chọn tất cả ảnh đã tag |
| `Ctrl/Cmd+Shift+Y` / `M` / `R` | Copy / Di chuyển / Đổi tên |
| `Ctrl/Cmd+Shift+O` | Sắp xếp & đổi tên bộ ảnh nhiều máy |
| `Ctrl/Cmd+Shift+L` | Lọc ảnh theo số khách chọn |
| `Ctrl/Cmd+Shift+S` | Xuất JPEG thu nhỏ (đóng dấu logo / chữ) |
| `Ctrl/Cmd+Shift+P` | Trình chiếu toàn màn hình |
| `Ctrl/Cmd+Shift+K` | Thống kê bộ ảnh |
| `Ctrl/Cmd+E` | Mở bằng ứng dụng chỉnh sửa |
| `F1` | Bảng phím tắt |

## Dành cho lập trình viên

Cần Node.js 20 trở lên.

```bash
cd tmv-photopick
npm install
npm start          # chạy app
npm test           # chạy test
npm run dist:win   # build bộ cài Windows (chạy trên Windows)
npm run dist:mac   # build .dmg macOS (chạy trên macOS)
```

Cấu trúc:

```
src/main/      Tiến trình chính (Electron + Node)
  main.js        cửa sổ, menu, IPC, giao thức rc:// phục vụ ảnh
  metadata.js    đọc/ghi EXIF, IPTC, XMP qua ExifTool
  previews.js    trích JPEG preview từ RAW, cache thumbnail
  ingest.js      nhập ảnh từ thẻ nhớ
  fileops.js     copy / di chuyển / đổi tên
  template.js    biến tên file, Code Replacement
build/make_icon.py  vẽ icon (mũ bucket vàng + máy ảnh)
src/renderer/  Giao diện (HTML/CSS/JS thuần, lưới ảnh ảo hoá + Web Worker tạo thumbnail)
test/          Unit test
```

Công nghệ: [Electron](https://www.electronjs.org/) và [ExifTool](https://exiftool.org/) của Phil Harvey (qua `exiftool-vendored`, đã đóng gói sẵn, người dùng không phải cài thêm gì).
