# Gửi thông báo tới người dùng TMV PhotoPick

Từ bản **1.6.6**, app đọc file `web/photopick/thongbao.json` trên trang photopick.tungmuvang.in:

- 8 giây sau khi mở app, và cứ 3 tiếng một lần khi app để mở.
- Mỗi thông báo hiện **một lần** cho mỗi máy (giữa màn hình, kèm nút bấm nếu có).
- Máy không có mạng: lần sau có mạng sẽ nhận.

## Cách gửi

Nhắn Claude nội dung thông báo, hoặc tự sửa file rồi triển khai lại trang web:

```json
{
  "notices": [
    {
      "id": "2026-12-08-cap-nhat-166",
      "title": "Đã có bản 1.6.6, cập nhật ngay!",
      "body": "Bản mới có:\n- **Chuyển ảnh mượt** hơn\n- Sửa lỗi kiểm tra cập nhật",
      "button": { "text": "Tải bản mới", "url": "https://photopick.tungmuvang.in/#tai-ve" },
      "until": "2026-12-31",
      "maxVersion": "1.6.5"
    }
  ]
}
```

| Trường | Bắt buộc | Ý nghĩa |
| --- | --- | --- |
| `id` | có | Mã riêng của thông báo. Đổi `id` là gửi lại cho tất cả mọi người. |
| `title` | có | Tiêu đề |
| `body` | | Nội dung: xuống dòng bằng `\n`, `**in đậm**`, dòng bắt đầu bằng `- ` là gạch đầu dòng |
| `button` | | Nút bấm mở link. Chỉ mở được link `tungmuvang.in`, `github.com` và trang Facebook Tùng Mũ Vàng |
| `from`, `until` | | Chỉ hiện trong khoảng ngày (dạng `YYYY-MM-DD`) |
| `minVersion`, `maxVersion` | | Chỉ gửi cho các bản trong khoảng này. Ví dụ nhắc cập nhật lên 1.6.7: `maxVersion` = `1.6.6` (chỉ máy còn dùng 1.6.6 trở về trước nhận) |
| `platforms` | | `["win32"]` chỉ Windows, `["darwin"]` chỉ Mac |

Có nhiều thông báo thì app hiện lần lượt, mỗi lần kiểm tra hiện một cái. Xoá thông báo khỏi file là ngừng gửi
(ai đã xem thì thôi, ai chưa xem thì không nhận nữa).

> Lưu ý: bản 1.6.5 trở về trước chưa có tính năng này. Người dùng các bản đó vẫn được bảng cập nhật mời lên bản mới khi mở app.

## Cách dễ nhất: trang quản trị

Vào **https://photopick.tungmuvang.in/admin**, đăng nhập Google bằng `tungmuvang@gmail.com`:
soạn, xem trước, bật/tắt, gửi lại, xoá thông báo. Lưu xong, app người dùng nhận trong vòng vài giờ (không cần sửa code).

Thông báo trên trang quản trị lưu ở sheet **Thông báo** trong Google Sheet. File `thongbao.json` ở trên chỉ dùng
khi máy chủ Apps Script không trả lời.
