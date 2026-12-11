# UI-TASTE-01 — Hệ thống thiết kế dùng chung và đồng bộ giao diện web

- **Trạng thái:** ĐÃ DUYỆT (PO, 2026-12-05). Quyết định: (1) base baseline production `37a5a4a`; (3) bỏ phần trang trí lặp, giữ khẩu hiệu một lần; (4) mobile dùng thanh trên + menu toàn màn hình; (5) cho phép `React.lazy`; (6) xóa mã chết chế độ tối; duyệt contract như đã viết. (2) Hướng màu: PO chưa trả lời — token tách màu nhấn thành một biến, tạm giữ đỏ son đang chạy trên production cho tới khi PO chọn.
- **Hoàn thành (2026-12-05):** đã làm xong, chờ PO review PR; báo cáo `docs/Review/UI-TASTE-01-HANDOFF.md`. Chờ PO ghi nhận sửa đổi nhỏ của mục 6 (handler/prop trình bày cho overlay trong khung, xem handoff mục 5 — M3).
- **Checkpoint:** phần trình bày của web SPA (sau CORE-01 / UI-02 / REL-01). Không mở checkpoint mới về nghiệp vụ.
- **Base đề xuất:** `37a5a4a` (baseline production, `origin/release/production-baseline-20261127`). Worktree `C:\Users\admin\Documents\XueXiHanyu-UI-TASTE-01`, nhánh `claude/ui-taste-01-design-system`.
- **Bằng chứng khảo sát:** `docs/Review/UI-TASTE-01-SURVEY.md`, 78 ảnh trong `artifacts/ui-taste-01/before/`.
- **Phương pháp:** skill `design-taste-frontend` (tasteskill 2.5.1), chỉ áp dụng phần dành cho giao diện ứng dụng (xem mục 3).

## 1. Mục tiêu

Thay ba lớp theme chồng nhau (`index.css` → `ink.css` → `cultural-theme.css`) và các giá trị cứng trong CSS theo module bằng **một** hệ thống design token và một bộ thành phần dùng chung, áp dụng đồng bộ cho mọi màn học viên, giáo viên và admin trên desktop và mobile; đồng thời cải thiện tốc độ tải trang và khả năng truy cập. Giao diện giữ tiếng Việt. Logic nghiệp vụ, API, phân quyền và dữ liệu giữ nguyên.

## 2. Trong phạm vi

1. **Token** (một file nguồn, ví dụ `apps/web/src/styles/tokens.css`):
   - Màu: một màu mực (chữ), một màu nhấn (nút chính, link, focus, mục đang chọn), 3 nền (trang, bề mặt, phụ), một màu đường kẻ, và các màu trạng thái có nghĩa (thành công, cảnh báo, lỗi, thông tin). Giao diện 90–95% trung tính; màu chỉ dùng khi mang nghĩa.
   - Chữ: một thang cỡ (12 nhãn nhỏ nhất cho meta → 14 → 16 thân → 18 → 20 → 24 → 32 tiêu đề trang), chữ người dùng đọc ≥16px, nhãn 13–14px viết hoa đầu câu (bỏ chữ in hoa giãn cách), một thang độ đậm. Giữ Noto Sans / Noto Sans SC đang tự host.
   - Khoảng cách 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64; bán kính 3 mức (control, panel, card); một độ dày đường kẻ; một bóng (hoặc không bóng).
   - Breakpoint: 3 mức (≤640 phone, 641–1023 tablet, ≥1024 desktop) thay cho 11 mức hiện tại.
2. **Thành phần dùng chung** (CSS class + nếu cần component React thuần trình bày, ví dụ `apps/web/src/ui/`): khung trang (sidebar + vùng nội dung, header trang với tiêu đề/mô tả/hành động), nút (chính, phụ, văn bản, nguy hiểm; một chiều cao 44px; trạng thái hover/nhấn/disabled/đang xử lý), trường form (nhãn, gợi ý, lỗi dưới trường với `aria-describedby`/`aria-invalid`), select, checkbox/radio, thẻ (một kiểu), thẻ số liệu, bảng/danh sách dòng, huy hiệu trạng thái, thông báo (info/success/warning/error, một kiểu), trạng thái rỗng, trạng thái đang tải (giữ chỗ để không nhảy bố cục), trạng thái lỗi có nút "Thử lại", phân trang, breadcrumb.
3. **Áp dụng cho mọi màn** trong `apps/web/src`: `screens/` (đăng nhập, hôm nay, làm bài, kết quả), `classrooms/` (không gian học viên, ghi danh lớp), `teacher/` (tổng quan, lớp, giao bài, biểu mẫu), `curriculum/` (khóa học, bài học, soạn bài), `admissions/`, `dictionary/` (tra cứu, quản lý/xuất bản), `flashcards/`, `learning-tools/`, `lesson-preview/`, và các phần dùng chung (`App.tsx`, `WorkspaceBrand`, `CulturalWelcome`, `StudentReturn`, `InkArtwork`).
4. **Điều hướng nhất quán:** cùng một khung sidebar cho mọi màn trong không gian (bao gồm từ điển, flashcard, công cụ học tập, tiếng Trung chuyên ngành); `aria-current="page"` cho mục đang chọn; nhãn không xuống dòng ở desktop; trên phone: thanh trên cùng gọn + nút menu (có `aria-expanded`) mở danh sách điều hướng toàn màn hình, nội dung là thứ đầu tiên người dùng thấy.
5. **Bỏ phần trang trí lặp lại** (cần PO xác nhận, mục 10.3): banner teal "Mỗi ngày, hiểu thêm một chút." ở đầu mọi màn học viên, các eyebrow in hoa lặp lại, khung viền san hô trang đăng nhập, thương hiệu lặp hai lần ở trang đăng nhập. Không xóa chữ hướng dẫn mang thông tin.
6. **Khả năng truy cập:** tương phản chữ thường ≥4.5:1, chữ lớn và thành phần giao diện ≥3:1; một focus ring duy nhất hiện ngay khi Tab, không bị header che; vùng chạm ≥44×44px; mọi nút chỉ có icon có `aria-label` tiếng Việt; tiêu đề đi từng cấp; `prefers-reduced-motion` tắt chuyển động; skip link giữ nguyên.
7. **Hiệu năng tải trang:** tách bundle theo màn/vai trò bằng `React.lazy` + `Suspense` (đăng nhập và học viên không tải mã giáo viên/admin); xóa CSS chết từ ba theme cũ; ảnh có `width/height`, ảnh đăng nhập `fetchpriority="high"`; preload đúng một file font Latin chính; không thêm thư viện runtime mới.
8. **Chuyển động nhẹ:** nút đổi nền khi hover và lún khi nhấn, thẻ có link nâng 2px khi hover, chuyển cảnh ≤200ms, tất cả tắt dưới reduced-motion. Không fade-in theo cuộn, không parallax.
9. **Kiểm thử và bằng chứng:** cập nhật selector trong test hiện có chỉ khi markup thay đổi (không nới assertion), thêm một browser harness mới `apps/web/test/ui-taste-01-browser.cjs` kiểm tra không tràn ngang, focus, tap-size, tương phản và chụp ảnh các màn chính ở 1440/768/390; ảnh trước/sau đính kèm PR.

## 3. Cách dùng skill `design-taste-frontend`

Skill này viết cho website giới thiệu công ty. XueXiHanyu là ứng dụng học tập, nên chỉ áp dụng:

- **Áp dụng:** `references/system.md` (một hệ thống: một cặp nút, một kiểu thẻ, một thang bán kính, một kiểu link, thang khoảng cách, quy tắc chữ ≥16px cho chữ cần đọc, nhãn viết hoa đầu câu không giãn chữ, quy tắc màu một điểm nhấn, công thức form và lỗi dưới trường, mục Access), `references/motion.md` (hover/nhấn/focus, reduced-motion), `references/perf.md` (ngân sách tải: JS, CSS, font, ảnh, layout shift), phần "Never" (không violet, không fade-in theo cuộn).
- **Không áp dụng** (đặc thù landing page): "một section mỗi màn hình", hero có ảnh/hiệu ứng, ảnh stock, moment/scene, icon thương hiệu thật, deal palette ngẫu nhiên, `gate.mjs`/`consistency.mjs` làm điều kiện nghiệm thu (các script này kiểm tra trang tĩnh một trang, không chạy được trên SPA có đăng nhập). Có thể chạy `perf.mjs` trên bản build trang đăng nhập để tham khảo.

## 4. Ngoài phạm vi (rõ ràng)

- Mọi thay đổi trong `apps/api`, `prisma/` (schema, migration), `deploy/`, `scripts/`, Docker/nginx, biến môi trường, feature flag.
- Thay đổi logic nghiệp vụ, luồng dữ liệu, gọi API, phân quyền, quy tắc mastery/tiến độ/chấm điểm, nội dung bài học.
- Thay đổi chữ hiển thị mang thông tin (nhãn, hướng dẫn, thông báo lỗi) ngoài: (a) xóa phần trang trí lặp ở mục 2.5, (b) thêm `aria-label`/chữ cho trình đọc màn hình, (c) sửa chữ bị cắt/xuống dòng bằng bố cục chứ không đổi chữ. Mọi đổi chữ khác cần PO duyệt riêng.
- Chế độ tối (dark mode): chỉ xóa mã chết, không làm mới (trừ khi PO yêu cầu, mục 10.6).
- Thêm dependency runtime (thư viện UI, Tailwind, icon pack…). Dev dependency cũng không thêm nếu không cần.
- Sửa các lỗi test có sẵn ở `core-realstack.cjs` (ghi trong báo cáo khảo sát) — đề xuất task riêng.
- Màn Study Set/Learn/Test/Mastery của PR #3 (trừ khi PO chọn base PR #3, mục 10.1).
- Triển khai lên xuexihanyu.online, merge, push vào nhánh release/main, ghi DB production.

## 5. Tài liệu/hợp đồng chi phối

`AGENTS.md` (§4, §5 "UI depends on application/API contracts", §7, §8, §10, §11), `docs/Planning/UI-02-TASK-CONTRACT.md`, `UI-03`, `UI-05`, `UI-V5-TASK.md` (thiết kế trước đó bị thay thế về mặt trình bày, không thay đổi hành vi), hợp đồng API hiện có (không đổi).

## 6. File được phép sửa

- `apps/web/src/**/*.css` (gộp/xóa `index.css`, `ink.css`, `cultural-theme.css` vào token + thành phần mới; `assets/fonts/fonts.css` chỉ để bỏ khai báo không dùng).
- File mới: `apps/web/src/styles/*.css`, `apps/web/src/ui/*.tsx` (component trình bày thuần, không gọi API).
- `apps/web/src/**/*.tsx`: chỉ đổi `className`, cấu trúc markup trình bày, thuộc tính ARIA, `React.lazy` import; không đổi state, handler, gọi API, điều kiện phân quyền.
- `apps/web/src/main.tsx` (thứ tự import CSS), `apps/web/index.html` (meta theme-color, preload font).
- `apps/web/src/ui-vi.ts`: chỉ thêm chuỗi `aria-label`; không sửa chuỗi hiện có (trừ mục 2.5 nếu PO duyệt).
- `apps/web/test/**`: harness mới; cập nhật selector khi markup đổi.
- `docs/Planning/UI-TASTE-01-TASK-CONTRACT.md`, `docs/Review/UI-TASTE-01-*.md`, `PROJECT_STATE.md` (dòng trạng thái khi đóng task).

## 7. Tiêu chí nghiệm thu

1. Chỉ còn **một** tập token gốc; không còn `--v5-*`, không còn ghi đè `--clp-*` theo tầng. Số mã màu hex ngoài file token ≤ 10 (chỉ trong minh họa SVG/ảnh); cỡ chữ, bán kính, khoảng cách trong CSS module dùng token.
2. Đúng một kiểu nút chính và một kiểu nút phụ trên mọi màn; một kiểu thẻ; một kiểu thông báo; một kiểu trạng thái rỗng; một kiểu đang tải; một kiểu lỗi có "Thử lại".
3. Mọi màn học viên/giáo viên/admin dùng cùng khung điều hướng; mục đang chọn có `aria-current`.
4. Ở 390px: nội dung chính hiện trong màn hình đầu tiên (điều hướng nằm sau nút menu); không tràn ngang ở 320, 390, 768, 1024, 1440.
5. Truy cập: chữ thường ≥4.5:1, thành phần ≥3:1; focus nhìn thấy trên mọi control; vùng chạm ≥44px ngoài chữ trong đoạn văn; mọi control có tên; không chữ nào dưới 12px.
6. Hiệu năng (bản build, trang đăng nhập): JS tải ban đầu giảm ≥30% so với 410 KB; CSS giảm ≥40% so với 173 KB (không tính `@font-face`); CLS < 0.1 khi tải tổng quan học viên; số file font tải ở trang đăng nhập không tăng.
7. Không thay đổi hành vi: toàn bộ unit test web và browser harness hiện có PASS (trừ các lỗi có sẵn đã ghi, so sánh với baseline cùng điều kiện); không có thay đổi trong `apps/api`, `prisma`, `deploy`.
8. Ảnh trước/sau cho cùng các màn ở 1440 và 390 đính kèm PR; reviewer độc lập (subagent chỉ đọc) đã review và các finding CRITICAL/HIGH đã sửa.

## 8. Kiểm thử phải chạy

- `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` trong `apps/web`; `npm run build -w @clp/web`.
- Browser harness có sẵn (Playwright + Chrome, chỉ dữ liệu tổng hợp): `vi01-browser.cjs`, `teacher-browser.cjs`, `teacher-dashboard-browser.cjs`, `learning-tools-browser.cjs`, `mcq-order-browser.cjs`; real-stack `core-realstack.cjs`, `pr01-realstack.cjs`, `lc03b-realstack.cjs` trên cluster PostgreSQL dùng một lần (không bao giờ 5432) — chạy trên baseline trước để có kết quả đối chiếu.
- Harness mới `ui-taste-01-browser.cjs` (mục 2.9).
- Toàn bộ suite trước khi đóng (AGENTS.md §7): `npm test` ở gốc; API suite chạy để xác nhận không bị ảnh hưởng (không có thay đổi API).
- `npm run secret-scan`, `git diff --stat` xác nhận chỉ có file trong mục 6.

## 9. Bảo mật / dữ liệu / migration

Không có migration, không đổi schema, không đổi cấu hình hay secret. Không đổi phân quyền; ẩn/hiện trên UI không được dùng thay cho kiểm tra phía server. Ảnh chụp chỉ dùng tài khoản tổng hợp `@example.invalid` trên DB dùng một lần. Rollback: revert nhánh (chỉ là thay đổi web tĩnh). Triển khai (nếu sau này PO cho phép) chỉ là thay image web; API và DB giữ nguyên.

## 10. Câu hỏi cần PO quyết định trước khi làm

1. **Base — ĐÃ QUYẾT (PO, 2026-12-05): baseline production `37a5a4a`.** Câu hỏi gốc: làm trên baseline production `37a5a4a` (đề xuất — đúng thứ đang chạy, PR #3 chưa merge) hay trên PR #3 `claude/quizlet-study-engine` @ `2c1d0a9` (có thêm thư mục `study/` và các màn Study Set/Learn/Test/Mastery)? Nếu chọn baseline, PR #3 sẽ phải rebase và áp hệ thống mới cho các màn của nó sau.
2. **Hướng màu:** giữ bảng màu văn hóa hiện tại nhưng gom về **một** màu nhấn đỏ son trên nền kem trung tính, teal chỉ còn là màu trạng thái "thông tin" (đề xuất); hay chọn hướng khác (ví dụ mực navy của UI-03)?
3. **Phần trang trí lặp:** đồng ý bỏ banner "Mỗi ngày, hiểu thêm một chút." ở đầu mọi màn học viên, các eyebrow in hoa và khung san hô của trang đăng nhập (giữ khẩu hiệu một lần ở trang đăng nhập/tổng quan)?
4. **Điều hướng mobile:** thanh trên + menu toàn màn hình (đề xuất) hay thanh tab cố định ở đáy với 4–5 mục chính + "Thêm"?
5. **Tách bundle:** cho phép dùng `React.lazy` để tách mã theo vai trò/màn (chỉ thay đổi cách tải, không đổi hành vi)?
6. **Chế độ tối:** xóa mã chết (đề xuất) hay đưa vào phạm vi?

## 11. Báo cáo hoàn thành (khi làm xong)

Theo AGENTS.md §11: task ID/trạng thái, file đã đổi, hành vi, lệnh test + kết quả chính xác, giới hạn/phát hiện, migration/config (dự kiến: không), scope/contract có đổi không (dự kiến: KHÔNG), link PR, thư mục ảnh trước/sau.
