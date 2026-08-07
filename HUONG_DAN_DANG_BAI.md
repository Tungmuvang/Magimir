# 📖 HƯỚNG DẪN ĐĂNG BÀI, TẢI ẢNH & SỬA BÀI VIẾT MAGIMIR SUPPORT

Hệ thống đã được sắp xếp gọn gàng theo **Cấu trúc Đa Trang (Multi-Page HTML Architecture)**.

---

## 🖼️ HƯỚNG DẪN CHÈN VÀ UP ẢNH VÀO BÀI VIẾT

Bạn có **2 cách** để up và chèn hình ảnh minh họa vào bài viết:

### 📁 CÁCH 1: Up ảnh trực tiếp trong dự án (Khuyên Dùng - Tự động đẩy lên Cloudflare Pages)

1. Tôi đã tạo sẵn thư mục `images` tại: `i:\auto magimir\Huongdan\images\`.
2. Bạn chỉ cần **copy các file hình ảnh** của bạn (file `.png`, `.jpg`, `.webp`) bỏ vào thư mục `images` này (ví dụ đặt tên file là `buoc-1.png`, `fix-loi-key.png`...).
3. Mở file bài viết trong thư mục `docs/` (ví dụ `docs/fix-loi.html`), dán thẻ ảnh `<img>` bên dưới vào vị trí muốn hiển thị:

```html
<!-- MẪU CHÈN ẢNH TỪ THƯ MỤC IMAGES -->
<div style="margin: 1.5rem 0; text-align: center;">
  <img src="../images/buoc-1.png" alt="Ảnh minh họa bước 1" style="max-width: 100%; border-radius: 0.85rem; border: 1px solid #cbd5e1; box-shadow: 0 4px 12px rgba(0,0,0,0.08);">
  <p style="font-size: 0.85rem; color: #64748b; margin-top: 0.5rem; italic;">Hình 1: Mô tả hình ảnh minh họa bước 1</p>
</div>
```

> ⚠️ **Lưu ý quan trọng**:
> - Nếu chèn ảnh trong các bài ở thư mục `docs/*.html`, đường dẫn ảnh sẽ là: `src="../images/ten-anh.png"` (có `../` ở đầu).
> - Nếu chèn ảnh ở trang chủ `index.html`, đường dẫn ảnh sẽ là: `src="images/ten-anh.png"`.

---

### 🌐 CÁCH 2: Dùng link ảnh từ Web bên ngoài (Imgur, Facebook, Postimages...)

Nếu bạn đã có sẵn link ảnh online, bạn chỉ cần dán link ảnh trực tiếp vào thẻ `<img>`:

```html
<img src="https://i.imgur.com/link-anh-cua-ban.png" alt="Ảnh minh họa" style="max-width: 100%; border-radius: 0.85rem;">
```

---

## 📁 Bố Cục Thư Mục Dự Án:

```text
i:\auto magimir\Huongdan\
├── index.html                   <-- Trang chủ chính
├── styles.css                   <-- CSS dùng chung
├── app.js                       <-- JS dùng chung
├── HUONG_DAN_DANG_BAI.md       <-- File hướng dẫn quản lý bài
├── images/                      <-- THƯ MỤC CHỨA HÌNH ẢNH CỦA BẠN 🖼️
└── docs/                        <-- THƯ MỤC CHỨA CÁC FILE BÀI VIẾT 📑
    ├── huong-dan-chinh.html
    ├── kich-hoat-nhanh.html
    ├── fix-loi.html
    ├── thanh-toan.html
    ├── cai-dat.html
    ├── color-match.html
    ├── tether-shooting.html
    ├── people-removal.html
    └── lien-he.html
```

---

## 🆕 CÁCH THÊM BÀI FIX LỖI MỚI (3 BƯỚC):

1. Vào thư mục `docs/`, nhân bản file `fix-loi.html` -> Đổi tên thành `fix-loi-moi.html`.
2. Sửa nội dung file `docs/fix-loi-moi.html` và chèn hình ảnh minh họa.
3. Mở file `index.html` ở ngoài trang chủ, dán đường dẫn `<a href="docs/fix-loi-moi.html" class="card-item fix-card">` -> Hoàn tất!
