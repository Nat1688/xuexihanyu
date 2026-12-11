# LESSON-RICH-05 — Quyển 4 đầy đủ theo khung bài học

## Yêu cầu của Owner (11/12/2026)
Sau khi Quyển 3 (LESSON-RICH-04) được triển khai, Owner chọn "Làm Quyển 4".

## Phạm vi
- **Quyển 4 · Bài 11–20** trong `apps/web/public/han-ngu/index.html`, chỉ đổi dữ liệu JSON
  `<script id="books">`; renderer giữ nguyên.
- Mỗi bài: `goals`, thông tin từ (`hv`, `pos`, `ex`, `note`) cho mọi từ đang có, thêm 4 từ mới,
  3–4 điểm ngữ pháp, 7 chữ Hán, 10 bài luyện, mẹo; `talk` gồm hai cảnh.
- Cảnh 1 giữ nguyên câu chữ và lời dịch của `dialogue` sẵn có (chỉ thêm pinyin và vai nói), vì phần
  "Tự luyện" hỏi lại nội dung đó; "A"/"B" trong câu hỏi đổi thành tên người nói. Cảnh 2 soạn mới.
- Giữ nguyên từ cũ. Cập nhật số từ (668 → 708) trên HomeHub và kiểm thử.

## Ngoài phạm vi
- Không chép nguyên văn sách giáo trình: nội dung tự soạn theo chủ đề bài.
- Không đổi renderer, API, DB, cơ chế khoá bản nghe/sách. Quyển 5–6: làm sau.

## Tiêu chí chấp nhận
1. Bài 11–20 Quyển 4 hiển thị đủ các phần mới, phần "Tự luyện" cũ vẫn trả lời được, không lỗi console.
2. Kiểm thử web xanh; review nội dung độc lập APPROVE; Owner xem trước rồi mới triển khai.
