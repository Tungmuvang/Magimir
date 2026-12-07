# Bảo trì TMV PhotoPick không cần Claude Code

Toàn bộ mã nguồn app và trang web nằm trên GitHub: **https://github.com/Tungmuvang/Magimir**.
Mọi công cụ lập trình đều sửa được: VS Code, Cursor, Windsurf, GitHub Copilot, ChatGPT/Codex, hoặc một lập trình viên.
Khi giao việc cho công cụ AI khác, đưa nó đọc file này trước.

## 1. Cấu trúc

| Thư mục / file | Là gì |
| --- | --- |
| `tmv-photopick/` | App (Electron, JavaScript). `src/main/` chạy nền, `src/renderer/` giao diện |
| `tmv-photopick/package.json` | **Số phiên bản app** (`version`), link máy chủ (`tmvAuth.licenseUrl`) |
| `tmv-photopick/test/` | Kiểm thử tự động (`npm test`) |
| `tmv-photopick/server/license.gs` | Mã Google Apps Script: đăng nhập, bản quyền, đánh giá, thông báo |
| `web/photopick/` | Trang photopick.tungmuvang.in (HTML thuần) |
| `web/photopick/capnhat.json` | Danh sách "Có gì mới" (app đọc để hiện nội dung bảng cập nhật) |
| `web/build-worker.py` | Đóng gói trang web thành 1 file `_worker.js` cho Cloudflare |
| `.github/workflows/tmv-photopick-build.yml` | Tự build app Windows + Mac khi phát hành |
| `.github/workflows/web-deploy.yml` | Tự đưa trang web lên khi `web/` thay đổi trên nhánh `main` |

## 2. Chạy thử app trên máy

Cần Node.js 20 trở lên.

```bash
git clone https://github.com/Tungmuvang/Magimir.git
cd Magimir/tmv-photopick
npm install
npm start        # mở app
npm test         # chạy kiểm thử, phải báo "fail 0"
```

## 3. Phát hành bản app mới

1. Sửa code, chạy `npm test`.
2. Tăng `version` trong `tmv-photopick/package.json` (ví dụ `1.6.6` → `1.6.7`).
3. Thêm mục mới **lên đầu** `web/photopick/capnhat.json`:
   ```json
   { "version": "1.6.7", "date": "2026-12-20", "items": ["**Tính năng mới**: mô tả ngắn", "Sửa lỗi ..."] }
   ```
4. Đưa lên nhánh `main` (commit/push, hoặc tạo Pull Request rồi Merge).
5. Vào **GitHub → Releases → Draft a new release**:
   - **Tag**: `tmv-photopick-v1.6.7` (đúng dạng này, bấm *Create new tag*), Target: `main`
   - Tiêu đề `TMV PhotoPick 1.6.7`, ghi chú tuỳ ý → **Publish release**
6. Tab **Actions** tự build trong ~15–20 phút và gắn 6 file (Windows cài đặt + portable, Mac chip Apple + Intel).
7. Xong. Không cần sửa gì thêm:
   - Trang web tự đổi nút tải sang bản mới khi đủ 6 file.
   - App của người dùng tự hiện bảng cập nhật khi mở.

## 4. Sửa trang web

Sửa file trong `web/photopick/` rồi đưa lên nhánh `main`. Quy trình **Deploy website** tự chạy và trang cập nhật sau ~1 phút
(cần cài token một lần, mục 6). Muốn chạy lại bằng tay: tab **Actions → Deploy website → Run workflow**.

Xem thử trên máy trước khi đưa lên: mở thẳng file `web/photopick/index.html` bằng trình duyệt
(phần đánh giá/thông báo cần máy chủ nên không chạy khi mở file trên máy).

## 5. Gửi thông báo cho người dùng

Không cần sửa code: vào **https://photopick.tungmuvang.in/admin**, đăng nhập Google bằng tài khoản quản trị
(`tungmuvang@gmail.com`; thêm người khác ở `ADMIN_EMAILS` trong Apps Script). Chi tiết: `HUONG_DAN_GUI_THONG_BAO.md`.

## 6. Cài một lần: token cho tự đưa web lên

1. Cloudflare → **My Profile → API Tokens → Create Token → Create Custom Token**.
   - Permissions: **Account · Cloudflare Pages · Edit**
   - Account Resources: tài khoản đang chứa dự án `tmv-photopick`
   - **Continue → Create Token**, copy token (chỉ hiện một lần).
2. GitHub → repo **Magimir → Settings → Secrets and variables → Actions → New repository secret**
   - Name: `CLOUDFLARE_API_TOKEN`, Secret: dán token → **Add secret**.
3. Thử: **Actions → Deploy website → Run workflow**, đợi dấu ✓ xanh.

## 7. Máy chủ Google Apps Script

Mã ở `tmv-photopick/server/license.gs`. Khi file này thay đổi:

1. Mở Google Sheet khách hàng → **Extensions → Apps Script**, thay toàn bộ mã bằng file mới.
2. Điền lại **`GOOGLE_CLIENT_SECRET`** (mã bí mật, **không** lưu trên GitHub; xem trong Google Cloud → Credentials → client Desktop,
   hoặc lưu trong Apps Script → Project Settings → Script properties với tên `GOOGLE_CLIENT_SECRET` rồi để trống trong code).
3. **Deploy → Manage deployments → ✏ → Version: New version → Deploy** (giữ nguyên URL).

Các trang trong Sheet: **Khách hàng** (bản quyền), **Đánh giá** (cột *Hiển thị* = `Ẩn` để ẩn), **Thông báo** (do trang /admin quản lý).

## 8. Những thứ không nằm trong mã nguồn

| Thứ | Ở đâu |
| --- | --- |
| Google Client secret (Desktop) | Apps Script (CONFIG hoặc Script properties) |
| Token Cloudflare | GitHub Secrets `CLOUDFLARE_API_TOKEN` |
| Khoá Gemini của người dùng | Trên máy từng người dùng (mã hoá) |

**Không bao giờ** đưa mã bí mật vào file trong repo: repo là công khai.
