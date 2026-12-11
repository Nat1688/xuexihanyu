# LESSON-RICH-01 — Bài mẫu theo khung bài học đầy đủ

## Yêu cầu của Owner (11/12/2026)
"Nội dung khi bấm vào học vẫn còn sơ sài" → chọn "Làm bài mẫu": làm thử 1–2 bài theo khung mới để
duyệt bố cục và độ sâu trước khi làm cả sáu quyển.

## Phạm vi
- Bài mẫu: **Quyển 1 · Bài 1 "Xin chào"** và **Quyển 2 · Bài 19 "Thử đồ"** (bài thứ 4 của quyển 2).
- `apps/web/public/han-ngu/index.html`:
  - Dữ liệu: thêm các trường **tuỳ chọn** cho bài: `goals`, `sounds`, `pairs`, `grammarPoints`, `talk`,
    `hanzi`, `drills`, `tip`; phần tử thứ 4 của `words` là thông tin từ (`hv` âm Hán Việt, `pos` từ loại,
    `ex` câu ví dụ, `note`). Mở rộng danh sách từ của hai bài mẫu.
  - Hiển thị: mục tiêu bài, từ vựng chi tiết, phát âm (Q1) có nghe và luyện phân biệt, nhiều điểm ngữ
    pháp có công thức / ví dụ / lỗi người Việt hay mắc, hội thoại theo cảnh có bật/tắt pinyin, nghe
    từng câu và đóng vai, chữ Hán (bộ thủ, số nét, Hán Việt) kèm lối sang công cụ tập viết, bài luyện
    nhiều dạng (nghe chọn, chọn đáp án, sắp xếp câu, gõ đáp án), mẹo/văn hoá, tốc độ phát bản nghe.
  - Bài **không có** trường mới hiển thị y như trước, trừ nút **tốc độ phát** (0,75× / 1× / 1,25×) cho bản nghe giáo trình, áp dụng cho mọi bài khi đã đăng nhập.
- Cập nhật số từ trên trang chủ SPA (HomeHub) và kiểm thử.

## Ngoài phạm vi
- Không chép nguyên văn sách giáo trình (bản quyền): nội dung tự soạn theo chủ đề bài.
- Không đổi API, DB, cơ chế khoá bản nghe/sách, không thêm thư viện hay dữ liệu nét chữ bên ngoài.
- 74 bài còn lại: làm sau khi Owner duyệt khung.

## Rủi ro
- Độ chính xác nội dung tiếng Trung (pinyin, Hán Việt, số nét): soạn cẩn thận, cần Owner/giáo viên
  duyệt trước khi nhân rộng.
- Nghe từng câu dùng giọng đọc của trình duyệt (Web Speech); máy không có giọng tiếng Trung sẽ không
  hiện nút nghe.

## Tiêu chí chấp nhận
1. Hai bài mẫu hiển thị đủ các phần mới trên desktop và điện thoại; mọi nút tương tác chạy được bằng
   chuột và bàn phím.
2. Các bài khác không đổi.
3. Thẻ ghi nhớ / Học / Kiểm tra / Ghép thẻ dùng được danh sách từ mở rộng; id gắn sao cũ giữ nguyên.
4. Kiểm thử web xanh; review độc lập APPROVE; Owner xem bản xem trước rồi mới triển khai.
