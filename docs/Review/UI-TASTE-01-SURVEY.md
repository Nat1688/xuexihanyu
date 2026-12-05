# UI-TASTE-01 — Khảo sát giao diện hiện tại (trước khi sửa)

- Ngày: 2026-12-05
- Nguồn: baseline production `37a5a4a` (`origin/release/production-baseline-20261127`), worktree `XueXiHanyu-UI-TASTE-01`, nhánh `claude/ui-taste-01-design-system`.
- Cách chạy: stack cục bộ dùng một lần (PostgreSQL 17 cluster mới trên 127.0.0.1:55441, API 3113, Vite 5198), tài khoản tổng hợp `*.core@example.invalid`, dữ liệu do kịch bản `core-realstack` tạo qua GUI (1 khóa học, 1 chương, 1 bài, 1 lớp, 1 lượt giao bài). Không đụng production.
- Ảnh: 78 ảnh full-page trong `artifacts/ui-taste-01/before/` (bị gitignore, không commit; sẽ đính kèm vào PR): đăng nhập, xác thực lỗi, đăng ký; học viên, giáo viên, admin, giáo viên chưa có lớp (`stranger`), học viên mới (`signup`) × desktop 1440×900 và mobile 390×844. Không có trang nào bị tràn ngang.
- Chưa chụp được (nút mở trang mới/khác khung; sẽ chụp bằng tay trong giai đoạn làm): Tiếng Trung chuyên ngành, Công cụ học tập, Tự học, Quản lý từ điển (admin), màn làm bài/kết quả, soạn bài.

## Nguyên nhân gốc

Ba lớp theme chồng lên nhau, tải theo thứ tự trong `main.tsx`:
`index.css` (CP-00, có cả chế độ tối) → `ink.css` (UI-03, navy) → `cultural-theme.css` (UI-V5, kem/đỏ/teal). Mỗi lớp ghi đè token `--clp-*` của lớp trước và thêm token riêng (`--v5-*`), rồi các file CSS theo module (`teacher.css`, `dictionary.css`, `flashcards.css`, `curriculum.css`, `learning-tools.css`, `LessonReader.css`) lại đặt giá trị cứng. Kết quả là không có một nguồn sự thật nào cho màu, chữ, khoảng cách.

## Số liệu tĩnh (không tính `fonts.css`)

| Hạng mục | Hiện trạng |
|---|---|
| Mã màu hex khác nhau | 161 |
| Giá trị `font-size` khác nhau | 51 (0.65rem → clamp 5.4rem; 7 giá trị dưới 14px) |
| Giá trị `border-radius` | ~21 (3, 5, 6, 7, 8, 10, 12, 14, 16, 18, 20, 24, 28, 36px, 0.6rem, 999px…) |
| Breakpoint `@media` | 11 khác nhau (480, 600, 650, 720, 760, 850, 1000, 1100, 1600…) |
| Tiền tố class | `clp-` 334, `tw-` 105, `ink-` 30, `fc-` 21, `dict-` 21, `learning-` 10, `lesson-` 9, `cultural-` 6 |
| `style={{…}}` inline trong TSX | 9 |
| Chữ in hoa giãn cách (eyebrow) / `letter-spacing` | 33 khai báo |
| CSS build | 173 KB (chưa nén; ~2 100 dòng là `@font-face`) |
| JS build | 410 KB, một chunk duy nhất, không tách theo màn |
| Font | Noto Sans (8 file) + Noto Sans SC (98 subset) + Noto Serif SC; 5,2 MB trên đĩa, tải theo `unicode-range` |

Tương phản đo được (WCAG): chữ chính `#283c39`/kem 10.9:1, chữ phụ `#596d64`/kem 5.1:1, đỏ `#b63c35`/giấy 5.6:1, chữ trắng trên nút đỏ 5.7:1, viền ô nhập 3.3:1 — đều đạt AA. Viền thẻ `#e7d9ca` chỉ 1.35:1 nên thẻ gần như không có ranh giới (không vi phạm vì là trang trí, nhưng làm phân cấp yếu).

## Điểm không đồng bộ (theo ảnh)

### Màu và nền
1. Mỗi khối chọn một màu nền riêng: thẻ flashcard nền xanh nhạt, "Bước tiếp theo" nền xanh lá, thẻ số liệu nền kem, 4 thẻ số liệu giáo viên mỗi thẻ một màu (kem, xanh lá, hồng, xanh). Màu không mang nghĩa trạng thái.
2. Hai màu nhấn cạnh tranh: đỏ (nút, mục đang chọn) và teal (banner, số liệu, eyebrow, focus). Link màu teal, nút phụ màu đỏ.
3. Trang đăng nhập có viền đỏ san hô dày bao cả trang — không xuất hiện ở bất kỳ màn nào khác.

### Chữ
4. Nhãn eyebrow in hoa, giãn chữ, ~11px ("HỌC TIẾNG TRUNG CÙNG XUEXIHANYU", "MỖI NGÀY, HIỂU THÊM MỘT CHÚT", "BƯỚC TIẾP THEO") lặp ở mọi trang; dưới 13px và khó đọc với dấu tiếng Việt.
5. Cỡ tiêu đề trang không thống nhất: "Từ điển tiếng Trung" và "Khóa học & bài học" ~44px, "Flashcard ôn tập" và "Tổng quan học tập" ~24px, "Không gian giảng dạy" ~40px trong banner.
6. Nhãn số liệu 13px màu phụ, chữ số 32px teal; ghi chú giải thích 14px — nhiều đoạn văn người dùng cần đọc đang ở 14px.

### Bố cục
7. Banner teal "Mỗi ngày, hiểu thêm một chút." chiếm ~150px đầu mọi màn học viên (tổng quan, flashcard, tiến độ…), không có nội dung, đẩy nội dung thật xuống.
8. Từ điển (và các màn mở từ "Công cụ") bỏ khung sidebar, dùng layout riêng với nút "← Về không gian học tập" — người dùng mất điều hướng chính.
9. Sidebar 200px làm nhãn 2 từ xuống dòng ("Đăng ký khóa / học", "Flashcard ôn / tập", "Công cụ học / tập"); email giáo viên bị cắt giữa chữ ("teacher.core@example.i / nvalid").
10. Hai nhóm nút hành động chồng chéo trên tổng quan học viên ("Cập nhật tiến độ", "Xem lớp của tôi", "Mở flashcard ôn tập", "Xem bài được giao →", "Xem chi tiết tiến độ") — 5 nút, 3 kiểu, không có một hành động chính rõ ràng.
11. Trang đăng nhập có thương hiệu hai lần (chữ góc trái + logo trong thẻ) và nút "Công cụ học tập" lơ lửng góc phải.

### Nút, form, bảng
12. Ít nhất 4 kiểu nút: đỏ đặc có bóng đáy (3D), viền đỏ trên nền trong, nền hồng nhạt viền đỏ ("Xóa bộ lọc"), nút trắng/viền trắng trên banner teal; cao 44–52px tùy màn; nút phụ trên mobile tràn toàn chiều rộng kể cả hành động phụ ("Tải lại danh sách").
13. Nút "Xóa bộ lọc" trong từ điển rộng bằng một cột lưới, trông như một ô nhập.
14. Phân trang dùng nút phụ disabled nhạt màu, "Trang 1" là chữ trơn không căn giữa với nút.
15. Thẻ lớp học giáo viên có viền trái đậm + họa tiết vòng tròn + số thứ tự "01" — kiểu thẻ khác hẳn các thẻ khác.

### Trạng thái
16. Trạng thái rỗng có 3 kiểu: khung viền đứt (từ điển), câu văn trơn ("Không có yêu cầu đang chờ duyệt."), thẻ số liệu toàn số 0 kèm đoạn giải thích.
17. Thông báo thông tin (flashcard tự ôn) dùng thanh viền trái xanh — khác kiểu với thông báo lỗi/thành công ở chỗ khác. Thông báo lỗi đăng nhập cần kiểm tra thêm trong giai đoạn làm.
18. 13 chỗ hiển thị "Đang tải…" dạng chữ; không có skeleton/giữ chỗ nên trang nhảy bố cục khi dữ liệu về.

### Responsive (390px)
19. Toàn bộ 11 mục điều hướng học viên (9 mục giáo viên) hiển thị dạng lưới 2 cột ở đầu trang, chiếm cả màn hình đầu tiên trước khi thấy nội dung; không có menu thu gọn.
20. Thẻ số liệu xếp dọc từng thẻ một (mỗi thẻ ~80px) → trang tổng quan học viên dài ~2 900px.

### Khả năng truy cập
21. Focus ring teal 3px offset 4px — tốt, nhưng bị khai báo 3 lần ở 3 file với 3 màu khác nhau (cam, nâu, teal); thứ tự tải quyết định màu thắng.
22. `index.css` khai báo `color-scheme: light dark` + bảng màu tối, sau đó `ink.css`/`cultural-theme.css` ép `light` — chế độ tối là mã chết.
23. Cần kiểm tra trong giai đoạn làm: `aria-current` cho mục điều hướng đang chọn, nhãn cho nút chỉ có icon, `aria-live` cho thông báo (đã có ở 19 file).

### Hiệu năng
24. Một bundle JS 410 KB tải cả màn giáo viên/admin cho học viên và trang đăng nhập; chưa lazy-load theo vai trò/màn.
25. 173 KB CSS gồm cả ba theme chồng nhau (phần lớn quy tắc bị ghi đè).
26. Ảnh minh họa đăng nhập 86 KB WebP — chấp nhận được; cần thêm `width/height` và `fetchpriority` để tránh nhảy bố cục.

## Phát hiện ngoài phạm vi (ghi nhận, không sửa trong UI-TASTE-01)

- `apps/web/test/core-realstack.cjs` FAIL trên baseline `37a5a4a` tại bước "teacher creates course…": nút "Giao bài" **không** bị vô hiệu trong khi lệnh tạo khóa học đang chờ (assertion `workspace navigation disabled while hierarchy write is pending`). Có thể là lỗi thật (cho phép rời màn khi đang ghi) hoặc test lệch với code.
- Cùng file FAIL tại bước "ENROLL-01 actual GUI self signup…": không tìm thấy nút "Xin tham gia khóa học" sau khi học viên tự đăng ký.
- Khảo sát dùng bản sao không commit `artifacts/ui-taste-01/stack-survey.cjs` bỏ qua assertion thứ nhất và giữ stack chạy khi lỗi; file test gốc không bị sửa.
