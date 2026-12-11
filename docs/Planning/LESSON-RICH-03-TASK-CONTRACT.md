# LESSON-RICH-03 — Quyển 2 đầy đủ theo khung bài học

## Yêu cầu của Owner (11/12/2026)
Sau khi Quyển 1 (LESSON-RICH-02) được duyệt và triển khai, Owner chọn "Làm Quyển 2".

## Phạm vi
- **Quyển 2 · Bài 16–18, 20–30** (14 bài; bài 19 đã làm ở LESSON-RICH-01) trong
  `apps/web/public/han-ngu/index.html`, chỉ đổi dữ liệu JSON `<script id="books">`; renderer giữ nguyên.
- Mỗi bài: `goals`, thông tin từ (`hv`, `pos`, `ex`, `note`) cho mọi từ đang có, thêm 4 từ mới,
  3–4 điểm ngữ pháp, 7 chữ Hán, 10 bài luyện, mẹo; `talk` gồm hai cảnh.
- Cảnh hội thoại thứ nhất giữ nguyên câu chữ và lời dịch của đoạn hội thoại sẵn có (`dialogue`) vì phần
  "Tự luyện" hỏi lại nội dung đó; chỉ thêm pinyin và vai nói. Cảnh thứ hai soạn mới.
- Giữ nguyên từ cũ, nên id gắn sao không đổi. Cập nhật số từ (572 → 628) trên HomeHub và kiểm thử.

## Ngoài phạm vi
- Không chép nguyên văn sách giáo trình: nội dung tự soạn theo chủ đề bài.
- Không đổi renderer, API, DB, cơ chế khoá bản nghe/sách. Quyển 3–6: làm sau.

## Tiêu chí chấp nhận
1. Bài 16–30 hiển thị đủ các phần mới, phần "Tự luyện" cũ vẫn trả lời được, không lỗi console.
2. Kiểm thử web xanh; review nội dung độc lập APPROVE; Owner xem trước rồi mới triển khai.
