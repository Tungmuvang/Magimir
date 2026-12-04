# Bật đăng nhập Google cho TMV PhotoPick

Làm một lần, khoảng 15 phút. Xong bạn gửi cho Claude **2 thứ**: `Client ID` và `Web app URL`.
**Không gửi Client secret** — nó chỉ nằm trong Apps Script của bạn.

Danh sách khách sẽ nằm trong một Google Sheet của bạn (cột: Email, Tên, Mã bản quyền, Ngày cấp, Lần đăng nhập gần nhất, Số lần đăng nhập, Phiên bản, Hệ điều hành, Mã máy, Trạng thái).
Muốn khoá một khách: sửa ô **Trạng thái** của khách đó thành `Khoá` (khách đó sẽ không đăng nhập lại được).

---

## Bước 1 — Tạo Google Sheet + dán mã Apps Script

1. Vào https://sheets.new → đặt tên **TMV PhotoPick - Khách hàng**.
2. Menu **Tiện ích mở rộng → Apps Script**.
3. Xoá hết mã có sẵn, dán toàn bộ nội dung file `tmv-photopick/server/license.gs`, bấm **Lưu** (biểu tượng đĩa).

## Bước 2 — Tạo "OAuth Client" trên Google Cloud

1. Vào https://console.cloud.google.com → góc trên chọn dự án → **New project** → tên `TMV PhotoPick` → **Create**.
2. Menu ☰ → **APIs & Services → OAuth consent screen** (hoặc **Google Auth Platform**) → **Get started**:
   - App name: `TMV PhotoPick` · User support email: email của bạn → Next
   - Audience: **External** → Next
   - Contact information: email của bạn → Next → đồng ý → **Create**
   - Không cần thêm logo (thêm logo sẽ phải chờ Google duyệt).
3. Mục **Audience** → bấm **Publish app** → **Confirm** (trạng thái thành *In production*, để mọi tài khoản Google đều đăng nhập được).
   App chỉ xin quyền tên + email nên không cần Google duyệt.
4. Mục **Clients** → **Create client**:
   - Application type: **Desktop app** · Name: `TMV PhotoPick` → **Create**
   - Hiện ra **Client ID** (dạng `....apps.googleusercontent.com`) và **Client secret** (dạng `GOCSPX-...`). Copy cả hai.

## Bước 3 — Cất Client ID + secret vào Apps Script

1. Quay lại tab Apps Script → biểu tượng ⚙ **Project Settings** → kéo xuống **Script Properties** → **Add script property**:
   - `GOOGLE_CLIENT_ID` = Client ID ở bước 2
   - `GOOGLE_CLIENT_SECRET` = Client secret ở bước 2
2. **Save script properties**.

## Bước 4 — Deploy thành Web app

1. Nút **Deploy → New deployment** → bánh răng cạnh "Select type" → **Web app**.
2. Execute as: **Me** · Who has access: **Anyone** → **Deploy**.
3. Google hỏi quyền → **Authorize access** → chọn tài khoản → *Advanced* → *Go to … (unsafe)* → **Allow**
   (đây là script của chính bạn nên Google cảnh báo như vậy).
4. Copy **Web app URL** (dạng `https://script.google.com/macros/s/.../exec`).

Lưu ý: phải chọn đúng **Anyone** (không phải "Anyone with Google account"), nếu không app sẽ báo lỗi **HTTP 401**.

Kiểm tra: mở Web app URL trong **cửa sổ ẩn danh**, thấy `{"ok":true,"service":"TMV PhotoPick license"}` là đúng.

## Bước 5 — Gửi cho Claude

- Client ID
- Web app URL

Claude sẽ điền vào app (`package.json` → `tmvAuth`), phát hành bản mới. Từ bản đó, khi mở app mà chưa đăng nhập sẽ hiện màn hình đăng nhập Google.
Khách có thể bấm **Để sau** để dùng thử (chấm sao tối đa 2000 ảnh). Khi đăng nhập, khách nhận thẻ **Bản quyền vĩnh viễn**, và tên + email hiện ngay trong Sheet của bạn.

> Sửa mã Apps Script sau này: **Deploy → Manage deployments → ✏ → Version: New version → Deploy** (giữ nguyên URL).
