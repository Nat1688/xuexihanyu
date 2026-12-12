# LESSON-RICH-07 — Quyển 6 đầy đủ theo khung bài học

## Yêu cầu của Owner (12/12/2026)
Sau khi SYN-ORDER-01 được triển khai, Owner chọn "Làm Quyển 6".

## Phạm vi
- **Quyển 6 · Bài 14–26** trong `apps/web/public/han-ngu/index.html`, chỉ đổi dữ liệu JSON
  `<script id="books">`; renderer và mã chấm đáp án giữ nguyên.
- Mỗi bài: `goals`, thông tin từ (`hv`, `pos`, `ex`, `note`) cho mọi từ đang có, thêm 4 từ mới,
  3 điểm ngữ pháp, 7 chữ Hán, 10 bài luyện, mẹo; `talk` gồm hai cảnh.
- Cảnh 1 giữ nguyên câu chữ và lời dịch của `dialogue` sẵn có (chỉ thêm pinyin và vai nói), vì phần
  "Tự luyện" hỏi lại nội dung đó; "A"/"B" trong câu hỏi đổi thành tên người nói. Cảnh 2 soạn mới.
- Giữ nguyên từ cũ và các nghĩa đồng nghĩa (`alt`) đã có từ SYN-ORDER-01; được bổ sung `alt` mới.
  Từ mới trùng chữ với từ ở quyển khác phải dùng cùng nghĩa đã thống nhất.
- Thêm bài "Sắp xếp câu" (`sort`) cho Quyển 6 bằng cùng bộ sinh như SYN-ORDER-01; Quyển 1–5 giữ nguyên.
- Cập nhật số từ (760 → 812) trên HomeHub và kiểm thử.

## Ngoài phạm vi
- Không chép nguyên văn sách giáo trình: nội dung tự soạn theo chủ đề bài.
- Không đổi renderer, API, DB, cơ chế khoá bản nghe/sách.

## Tiêu chí chấp nhận
1. Bài 14–26 hiển thị đủ các phần mới, phần "Tự luyện" cũ vẫn trả lời được, không lỗi console.
2. Kiểm thử web xanh; review nội dung độc lập APPROVE; Owner đồng ý rồi mới triển khai.

## Dữ liệu / bảo mật
Không có thay đổi schema, migration hay dữ liệu học viên. Tiến độ học lưu theo chữ Hán nên không mất.
