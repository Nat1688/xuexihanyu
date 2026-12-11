# LESSON-RICH-02 — Quyển 1 đầy đủ theo khung bài học

## Yêu cầu của Owner (11/12/2026)
Sau khi duyệt và triển khai hai bài mẫu LESSON-RICH-01, Owner chọn "Làm Quyển 1": soạn tiếp các bài
còn lại của Quyển 1 theo cùng khung.

## Phạm vi
- **Quyển 1 · Bài 2–15** (14 bài) trong `apps/web/public/han-ngu/index.html`, chỉ thay đổi dữ liệu JSON
  `<script id="books">`; renderer giữ nguyên như LESSON-RICH-01.
- Mỗi bài: `goals`, thông tin từ (`hv`, `pos`, `ex`, `note`) cho mọi từ đang có, thêm 3 từ mới,
  2–3 điểm ngữ pháp trở lên có lỗi người Việt hay mắc, 2 cảnh hội thoại, 6–8 chữ Hán, 10 bài luyện, mẹo.
  Bài 2–10 có thêm phần phát âm (`sounds`, `pairs`) theo chủ đề ngữ âm của bài.
- Giữ nguyên từ cũ, thứ tự và nghĩa, nên id gắn sao (`q1b{n}:{hán}`) không đổi.
- Cập nhật số từ (530 → 572) trên HomeHub và kiểm thử.

## Ngoài phạm vi
- Không chép nguyên văn sách giáo trình: nội dung tự soạn theo chủ đề bài.
- Không đổi renderer, API, DB, cơ chế khoá bản nghe/sách.
- Quyển 2–6 (trừ bài mẫu 19): làm sau.

## Rủi ro
- Độ chính xác tiếng Trung (pinyin, Hán Việt, số nét, đáp án bài luyện): soát độc lập, cần Owner duyệt.

## Tiêu chí chấp nhận
1. Bài 1–15 Quyển 1 hiển thị đủ các phần mới, không lỗi console.
2. Bài ở các quyển khác không đổi (trừ bài mẫu 19).
3. Kiểm thử web xanh; review nội dung độc lập APPROVE; Owner xem bản xem trước rồi mới triển khai.
