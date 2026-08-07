# 🚀 Hướng Dẫn Đẩy Trang Web Hướng Dẫn Magimir Lên Cloudflare Pages (Miễn Phí 100%)

Trang web này được xây dựng chuẩn **Static Site**, siêu nhẹ, cực kỳ tối ưu để chạy trên **Cloudflare Pages** với tốc độ tải trang gần như tức thì, miễn phí SSL và miễn phí băng thông.

---

## ⚡ Cách 1: Tải Lên Trực Tiếp Bằng Giao Diện Web (Kéo & Thả - Khuyên Dùng)

Đây là cách đơn giản nhất, **không cần cài đặt phần mềm nào**:

1. Nén tất cả các file trong thư mục `Huongdan` (`index.html`, `styles.css`, `app.js`, `_headers`, `_redirects`) thành một file **`Huongdan.zip`** (Hoặc chọn trực tiếp toàn bộ thư mục).
2. Truy cập vào bảng điều khiển Cloudflare: [https://dash.cloudflare.com/](https://dash.cloudflare.com/) và đăng nhập tài khoản.
3. Ở menu bên trái, chọn **Workers & Pages** > Chọn thẻ **Pages**.
4. Bấm nút **Create application** (Tạo ứng dụng) > Chọn tab **Upload assets** (Kéo thả).
5. Đặt tên cho dự án (Ví dụ: `huongdan-magimir` hoặc `magimir-docs`).
6. Kéo thả file `Huongdan.zip` (hoặc thư mục `Huongdan`) vào ô tải lên.
7. Bấm **Deploy site**.
8. **Hoàn tất!** Cloudflare sẽ cấp cho bạn một tên miền miễn phí dạng: `https://huongdan-magimir.pages.dev`.

---

## 🛠️ Cách 2: Upload Nhanh Bằng Dòng Lệnh Wrangler (CLI)

Nếu bạn muốn deploy ngay từ máy tính thông qua dòng lệnh:

1. Mở Terminal / PowerShell tại thư mục `i:\auto magimir\Huongdan`.
2. Chạy lệnh sau:
   ```bash
   npx wrangler pages deploy ./ --project-name=huongdan-magimir
   ```
3. Đăng nhập tài khoản Cloudflare trong trình duyệt khi được yêu cầu.
4. Trang web sẽ được Upload và công khai tự động sau vài giây!

---

## 🌐 Gắn Tên Miền Tùy Chỉnh (Custom Domain)

Nếu bạn muốn gắn tên miền riêng (Ví dụ: `hdsd.tungmuvang.com` hoặc `magimir.hdsd.net` giống `adobe.hdsd.net`):

1. Vào trang quản trị dự án Cloudflare Pages của bạn > Chọn tab **Custom domains**.
2. Bấm nút **Set up a custom domain**.
3. Điền tên miền của bạn (Ví dụ: `hdsd.tungmuvang.com`).
4. Bấm **Continue** > Cloudflare sẽ tự động thêm bản ghi DNS CNAME và cấp chứng chỉ bảo mật SSL HTTPS miễn phí.

---

## 📂 Các File Đã Tạo Trong Thư Mục `Huongdan`

- `index.html`: Giao diện & nội dung tài liệu Hướng dẫn Magimir HaiCaoYun v3.5 PRO.
- `styles.css`: Hệ thống giao diện Dark/Light mode, hiệu ứng glassmorphism, responsive, callouts.
- `app.js`: Xử lý tìm kiếm nhanh Ctrl+K, chuyển đổi giao diện, nút copy 1-click, mục lục ToC tự động.
- `_headers`: Cấu hình Caching và bảo mật cho Cloudflare.
- `_redirects`: Đường dẫn tắt rút gọn.
- `wrangler.toml`: Cấu hình deploy tự động cho Cloudflare CLI.
