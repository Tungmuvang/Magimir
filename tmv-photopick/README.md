# TMV PhotoPick: xem, lọc và gắn metadata ảnh siêu nhanh (Windows + macOS)

> Sửa app hoặc trang web bằng công cụ khác (VS Code, Cursor, ChatGPT...): xem [BAO_TRI.md](BAO_TRI.md).

<img src="build/icon.png" width="128" alt="TMV PhotoPick">

**TMV PhotoPick** là phần mềm lọc ảnh (culling) và gắn metadata IPTC cho phóng viên ảnh, thợ chụp sự kiện, cưới và thể thao, theo kiểu quy trình của các phần mềm "photo culling" chuyên nghiệp:

**Nhập ảnh từ thẻ nhớ → Lướt & chọn ảnh → Gắn caption/keyword → Copy / mở bằng Lightroom, Photoshop**

## Tính năng

| Nhóm | Chi tiết |
|---|---|
| **Xem ảnh RAW tức thì** | Không giải mã RAW mà lấy ảnh JPEG preview nhúng sẵn trong file → lướt hàng nghìn ảnh rất nhanh. Tự xoay đúng chiều ảnh dọc. Thumbnail được tạo song song ở nền và lưu cache. |
| **Định dạng** | JPEG, PNG, WebP, HEIC, TIFF, DNG, và RAW: Canon (CR2, CR3, CRW), Nikon (NEF, NRW), Sony (ARW, SR2), Fujifilm (RAF), Olympus/OM (ORF), Panasonic (RW2), Pentax (PEF), Leica, Hasselblad (3FR), Phase One (IIQ), Samsung (SRW)… |
| **✨ Phân tích tự động (AI)** | Bấm **Phân tích** (`Ctrl/Cmd+J`): tìm **ảnh trùng / chụp liên tiếp gần giống** và gợi ý tấm **đẹp nhất** mỗi nhóm, phát hiện **ảnh mờ / rung**, **quá tối / cháy sáng**, và **nhắm mắt** (quét từng khuôn mặt, kể cả ảnh cưới đông người, phân biệt cười híp mắt / nhìn xuống; chạy offline ngay trên máy, không gửi ảnh đi đâu). Tuỳ chọn **kiểm tra lại bằng Gemini** (online, dùng khoá Gemini API miễn phí của bạn): chỉ gửi ảnh cắt khuôn mặt của các ảnh nghi nhắm mắt. Lọc nhanh "Ảnh xấu / Ảnh tốt / Trùng / Đẹp nhất…", rồi một cú bấm để chọn hết ảnh xấu, gắn nhãn đỏ hoặc tag ảnh tốt. Kết quả được lưu lại, mở lại thư mục không phải phân tích lại. |
| **⭐ Đánh giá & góp ý** | Menu **Trợ giúp → Đánh giá & góp ý** (cần đăng nhập Google): chấm sao, cảm nhận công khai trên trang web, góp ý riêng gửi về Sheet **Đánh giá** của Apps Script. Xong một bộ ảnh (xuất / copy / di chuyển ≥ 10 ảnh) app mời đánh giá một lần; đã đánh giá thì không hỏi lại. |
| **Giao diện màu** | 6 giao diện: Tối, Đen tuyền, Mũ Vàng, Xanh đêm, Xám trung tính (chuẩn để đánh giá màu ảnh), Sáng; cùng 8 màu nhấn có sẵn hoặc tự chọn màu bất kỳ (**Cài đặt**). |
| **Lọc ảnh (cull)** | Tag (`T`), chấm 0–5 sao (`0`–`5`), nhãn màu (`6`–`9`, `P`), chấm xong hiện to số sao ở giữa phía dưới màn hình và đứng yên ở ảnh đó (bật *Tự chuyển sang ảnh kế tiếp* trong Cài đặt nếu muốn). Lọc theo tag / số sao / nhãn / loại file / từ khoá; sắp xếp theo ngày chụp, tên, số sao… |
| **Loupe & So sánh** | `Space` xem ảnh lớn, lăn chuột để phóng to / thu nhỏ quanh con trỏ, `Z`, nút giữa hoặc nhấp chuột để zoom 100% và kéo để di chuyển; `C` so sánh 2–4 ảnh cạnh nhau. |
| **Metadata IPTC/XMP** | Headline, Caption, Keywords, Title, Creator, Credit, Copyright, Source, Location, City, State, Country, Instructions. Sửa **nhiều ảnh cùng lúc**, lưu/áp dụng **mẫu (template)**, hỗ trợ tiếng Việt (IPTC UTF-8). |
| **Code Replacement** | Gõ `\23\` → tự thay bằng "Nguyễn Văn A". Dùng `\23#2\` cho cột thứ 2. File text phân tách bằng Tab (xem `examples/code-replacement-mau.txt`). |
| **Biến trong caption** | `{date}`, `{camera}`, `{lens}`, `{iso}`, `{name}`, `{seq:3}`… |
| **Nhập ảnh (Ingest)** | Tự nhận thẻ nhớ (thư mục DCIM), copy sang **thư mục chính + backup cùng lúc**, tạo thư mục con theo ngày chụp (`{YYYY}/{date}`), đổi tên theo mẫu (`{date}_{seq:4}`), bỏ qua ảnh đã nhập, gắn mẫu IPTC ngay khi nhập, kiểm tra dung lượng sau khi copy. |
| **Xuất JPEG** | Thu nhỏ ảnh (1024–4096 px hoặc giữ nguyên), chọn chất lượng, đổi tên theo mẫu, giữ nguyên caption/keyword/EXIF, để gửi tòa soạn hoặc đăng mạng xã hội (`Ctrl/Cmd+Shift+S`). |
| **Menu chuột phải** | Tag, chấm sao, nhãn màu, áp mẫu, xuất, copy, đổi tên, mở bằng app khác, copy đường dẫn, xoá. |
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

**Cài trên Windows bằng bộ cài:** chạy `TMV-PhotoPick-Setup-x.y.z.exe` → chọn thư mục → **Install**. Bộ cài tạo biểu tượng **TMV PhotoPick** ngoài Desktop và trong Start Menu, gỡ được trong *Settings → Apps*. Cài bản mới đè lên bản cũ thì cài đặt, mẫu IPTC và kết quả phân tích vẫn được giữ.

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

> Phân tích tự động chỉ là **gợi ý**: phát hiện nhắm mắt cần mặt đủ lớn (từ khoảng 40 điểm ảnh) và không quay nghiêng hẳn; ảnh cố ý xoá phông/chuyển động có thể bị coi là "mờ". Chọn độ nhạy Thấp/Vừa/Cao trong hộp thoại phân tích.

## Phím tắt chính

| Phím | Chức năng |
|---|---|
| `←` `→` `↑` `↓` (+`Shift`) | Di chuyển / chọn nhiều |
| `Space` / `Enter` / nhấp đúp | Xem ảnh lớn |
| `T` | Tag / bỏ tag |
| `1`–`5`, `0` | Chấm sao / xoá sao |
| `6` `7` `8` `9` `P` | Nhãn Đỏ / Vàng / Xanh lá / Xanh dương / Tím |
| `C` | So sánh ảnh |
| `Delete` | Chuyển vào Thùng rác |
| `Ctrl/Cmd+S` | Lưu metadata |
| `Ctrl/Cmd+T` | Áp dụng mẫu IPTC |
| `Ctrl/Cmd+G` | Nhập ảnh từ thẻ nhớ |
| `Ctrl/Cmd+Shift+T` | Chọn tất cả ảnh đã tag |
| `Ctrl/Cmd+Shift+Y` / `M` / `R` | Copy / Di chuyển / Đổi tên |
| `Ctrl/Cmd+Shift+S` | Xuất JPEG thu nhỏ |
| `Ctrl/Cmd+E` | Mở bằng ứng dụng chỉnh sửa |
| `Ctrl/Cmd+J` | Phân tích tự động (trùng / mờ / nhắm mắt / phơi sáng) |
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
