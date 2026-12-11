# HANNGU-01 — Trang chủ tạm thời 3 mục với giáo trình Hán ngữ

Checkpoint: production baseline `release/production-baseline-20261127` (37a5a4a). Nhánh: `claude/hanngu-home-01`.

## Yêu cầu và quyết định của Owner (11/12/2026)

Owner yêu cầu tạm thời thay trang chủ xuexihanyu.online bằng trang học "Sáu quyển Hán ngữ", với 3 mục chính:
1. Giáo trình Hán ngữ (trang học dạng học phần: thẻ ghi nhớ, Học, Kiểm tra, Ghép thẻ).
2. Công cụ học tập (Pinyin Studio, tạo giấy tập viết) giữ nguyên.
3. Từ điển giữ nguyên.

Quyết định đã chọn:
- Từ điển giữ yêu cầu đăng nhập như hiện nay; không đổi quyền API.
- Lớp học, bài được giao, dashboard giáo viên và đăng ký khóa ẩn khỏi trang chủ nhưng vẫn vào được sau khi đăng nhập; không xóa/sửa dữ liệu.
- 11 sách PDF và 91 bản nghe CD (sách có bản quyền) chỉ mở được khi đã đăng nhập. Phần học từ vựng công khai.
- Triển khai chỉ sau khi Owner duyệt bản thử cục bộ.

## Trong phạm vi

- `apps/web/public/han-ngu/index.html`: trang học tĩnh, một tệp, dữ liệu 76 bài/516 từ nhúng sẵn, không gọi API ngoài `GET /api/auth/session` để biết đã đăng nhập chưa.
- Trang chủ SPA (`App.tsx` + `home/HomeHub.tsx`): 3 mục và nút Đăng nhập; hash `#dang-nhap`, `#cong-cu`, `#tu-dien` để trang tĩnh liên kết về.
- nginx: `location ^~ /han-ngu/media/` dùng `auth_request` tới `GET /auth/session` của API; tệp phục vụ từ thư mục chỉ đọc `/srv/han-ngu-media` (nếu chưa gắn thư mục: 404).
- Context audit cho phép đúng một tệp mới `apps/web/public/han-ngu/index.html`; test cập nhật.

## Ngoài phạm vi

- Không migration, không đổi schema, không ghi database, không đổi quyền/endpoint API.
- Không đưa PDF/MP3 vào Git hoặc image.
- Gắn thư mục media trên homelab (thêm volume chỉ đọc vào service `web` trong compose override của server) là bước hạ tầng riêng, cần Owner duyệt; `release.py rollout` chỉ cho phép đổi image nên bước này không đi cùng release.
- Không đổi nội dung giáo trình ngoài sửa nghĩa trùng `康复` (quyển 6, bài 15) thành "bình phục (sau bệnh, chấn thương)".

## Tiêu chí nghiệm thu

- Người chưa đăng nhập thấy trang chủ 3 mục; mở được giáo trình, công cụ học tập; bấm Từ điển thì được yêu cầu đăng nhập, đăng nhập xong mở Từ điển.
- Người đã đăng nhập thấy cùng 3 mục và nút vào không gian học tập/giáo viên như trước.
- `/han-ngu/media/*` trả 401 khi chưa đăng nhập, phục vụ tệp khi đã đăng nhập; không lọt xuống SPA fallback.
- Toàn bộ test web, test deploy (context/packaging/categories-proxy), typecheck, lint, build đạt.
- Chưa có test chạy nginx thật trên máy phát triển (không có Docker); hành vi 401/200/404/403 của `/han-ngu/media/` được kiểm bằng curl ở bước nghiệm thu sau triển khai (xem `docs/Operations/HANNGU-01-MEDIA-MOUNT.md`).

## Gộp UI-TASTE-01 (11/12/2026)

Web production đang chạy UI-TASTE-01 (`b5f23a6`). Owner chọn gộp vào để giữ giao diện này. Trang chủ, Công cụ, Từ điển dùng token UI-TASTE-01 (không còn khung san hô).

Thay đổi nhìn thấy so với TOOLS-01/UI-TASTE-01:
- `/` là trang chủ công khai; form đăng nhập ở `/#dang-nhap` (đã đăng nhập thì vào thẳng không gian học tập).
- Trang đăng nhập không còn nút "Công cụ học tập"; thay bằng "← Trang chủ" (trang chủ có mục Công cụ). Đóng Công cụ mở từ trang chủ trả về trang chủ và focus về nút "Mở công cụ".
- Test trình duyệt mở `/#dang-nhap` thay cho `/`.

## Bảo mật

auth_request chỉ chuyển cookie tới `/auth/session` (GET, không body). Mỗi yêu cầu media (kể cả từng đoạn Range khi tua audio hoặc xem PDF) đi qua AuthGuard: đọc phiên và người dùng, cập nhật `lastUsedAt` của phiên (`sessions.touch()`). Đây là tải ghi nhỏ đã chấp nhận cho giai đoạn tạm thời; nếu cần giảm, phải có đặc tả riêng cho một kiểm tra phiên chỉ đọc. API lỗi hoặc quá thời gian thì media trả 500 (đóng an toàn). Đường media không liệt kê thư mục (`autoindex off`), `nosniff`, `Cache-Control: private, no-store`.
