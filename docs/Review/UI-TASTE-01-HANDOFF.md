# UI-TASTE-01 — Báo cáo bàn giao (AGENTS.md §11)

Ngày: 2026-12-05 · Nhánh: `claude/ui-taste-01-design-system` · Base: baseline production `37a5a4a`
Hợp đồng: `docs/Planning/UI-TASTE-01-TASK-CONTRACT.md` (PO duyệt 2026-12-05) · Khảo sát: `docs/Review/UI-TASTE-01-SURVEY.md`

## 1. Task ID / trạng thái

UI-TASTE-01: **đã làm xong, chờ PO review PR**. Chưa merge, chưa deploy, không động vào production hay DB thật.
Hướng màu (câu hỏi 2 của hợp đồng) **PO chưa quyết**. Màu nhấn đang giữ đỏ son production và nằm trong một token duy nhất (`--c-accent`), nên đổi hướng chỉ cần sửa `styles/tokens.css`.

## 2. File đã đổi

- **Mới:**
  - `apps/web/src/styles/tokens.css`, `base.css`, `components.css`, `layout.css`
  - `apps/web/src/ui/WorkspaceMenu.tsx`
  - `apps/web/test/ui-taste-01-browser.cjs`
  - tài liệu `docs/Planning/UI-TASTE-01-TASK-CONTRACT.md`, `docs/Review/UI-TASTE-01-SURVEY.md`, file này
- **Xóa:** `apps/web/src/index.css`, `ink.css`, `cultural-theme.css`, `InkArtwork.tsx`
- **CSS module viết lại theo token:** `teacher/teacher.css`, `curriculum/curriculum.css`, `dictionary/dictionary.css`, `flashcards/flashcards.css`, `learning-tools/learning-tools.css`, `lesson-preview/LessonReader.css`
- **TSX (trình bày):**
  - `App.tsx` (lazy + Suspense, overlay trong khung)
  - `StudentWorkspace.tsx`, `TeacherWorkspace.tsx` (menu mobile, overlay, `aria-current`)
  - `TeacherDashboard.tsx`, `StudentDashboard.tsx`, `LoginScreen.tsx`, `CulturalWelcome.tsx`, `Flashcards.tsx`, `LearningTools.tsx`, `Curriculum.tsx` (bỏ eyebrow/InkArtwork trang trí)
  - lớp `clp-loading` ở các màn đang tải: `CourseAdmissions`, `ClassEnrollmentPanel`, `LessonReader`, `ExerciseScreen`, `TodayScreen`, `TeacherViews`
- **Entry:** `main.tsx` (thứ tự import CSS), `index.html` (meta `theme-color`, meta `description`)
- **Test có sẵn (chỉ cập nhật cách tới điều hướng, không đổi assertion):** `core-realstack.cjs` (helper `navTo`, 3 chỗ), `flashcards-browser.cjs`, `student-dashboard-browser.cjs` (mở nút "Menu" nếu đang thu gọn)

Không có thay đổi trong `apps/api`, `prisma`, `deploy`, `scripts`.

## 3. Hành vi đã làm

- **Một bộ token** (màu, cỡ chữ, khoảng cách 4–64, bán kính 8/12/16, chuyển động) và một bộ thành phần dùng chung:
  - nút chính/phụ, thẻ, thông báo, trạng thái rỗng, đang tải, ô thống kê;
  - focus ring 3px;
  - `prefers-reduced-motion`.
- Ngoài file token chỉ còn 0 mã hex.
- **Khung điều hướng thống nhất** cho học viên/giáo viên/admin:
  - Desktop: sidebar cố định.
  - Dưới 1024px: thanh trên + menu toàn màn hình (`aria-expanded`, `aria-controls`). Escape đóng menu và trả focus về nút. Khi menu mở, nội dung phía sau `inert`, trang không cuộn, header bị ẩn. Chọn một mục thì menu đóng và focus về nút "Menu".
- **Từ điển, Tiếng Trung chuyên ngành, Công cụ học tập** mở **trong** khung làm việc:
  - sidebar vẫn hiện và mục đang mở có `aria-current="page"`;
  - workspace bên dưới chỉ bị `hidden`, không unmount, nên tab và bản nháp trình soạn bài được giữ.
- **Bỏ trang trí lặp:** banner khẩu hiệu ở mọi màn, eyebrow in hoa, khung san hô của trang đăng nhập, InkArtwork. Khẩu hiệu giữ một lần ở đăng nhập/tổng quan.
- **Tách bundle bằng `React.lazy`:** TeacherWorkspace, StudentWorkspace, Dictionary, LearningTools, LessonReader, ExerciseScreen. Overlay có Suspense riêng nên workspace không bao giờ bị ẩn khi đang tải.
- **Hiệu năng (bản build):**

  | | Trước | Sau | Thay đổi |
  |---|---|---|---|
  | JS tải ban đầu | 410.4 KB | 248.6 KB | **−39%** |
  | CSS trang đăng nhập (không tính `@font-face`/comment) | 49,760 B | 21,173 B | **−57%** |
  | Tổng CSS mọi chunk | 49,760 B | ~31,900 B | −36% |

## 4. Test đã chạy và kết quả chính xác

| Lệnh | Kết quả |
|---|---|
| `npx prettier --check --end-of-line auto "src/**/*.{ts,tsx,css}"` (apps/web) | PASS. `npm run format:check` nguyên bản FAIL cả trên baseline vì CRLF của checkout Windows (58 file), không liên quan task này |
| `npm run lint` (web) | PASS, 0 cảnh báo |
| `npm run typecheck` (web) | PASS |
| `npm test` ở gốc | API 59 suite / 831 test PASS; web 15 suite / 131 test PASS |
| `npm run build -w @clp/web` | OK |
| `npm run secret-scan` | PASS (no findings) |
| `ui-taste-01-browser.cjs` (mới, stack dùng một lần; mỗi tài khoản đăng nhập một lần rồi dùng lại phiên để không chạm giới hạn đăng nhập của API) | **11/11 PASS**: token, overflow 320/390/768/1024/1440 cho đăng nhập + 3 vai trò, vùng chạm ≥44px, tương phản AA, focus 3px, menu mobile, `aria-current`, overlay ở 390px, logout khi đang mở công cụ, giáo viên quay lại trang dưới overlay không mất bản nháp |

**Fixture harness** (so với baseline, cùng điều kiện, Chrome):

| Harness | Baseline | Sau |
|---|---|---|
| mcq, learning-tools, typed-recall, cultural, credential | PASS | PASS |
| flashcards | PASS 9 | PASS 9 |
| student-dashboard | FAIL (assertion màu `rgb(24,51,75)` cũ) | FAIL cùng assertion đó |
| teacher-dashboard | FAIL (assertion màu hero) | FAIL cùng chỗ |
| ink-interface | FAIL (màu body) | FAIL |
| vi01 | FAIL (`/student/classes` chưa mock) | FAIL cùng lỗi |
| teacher | FAIL (`GET /teacher/overview` chưa mock) | FAIL cùng lỗi |
| cultural-invariants | FAIL (diff với dc44e9d) | FAIL |

**Real-stack:**

- `core-realstack.cjs` trên cluster PG17 dùng một lần (55441): kết quả giống baseline. Cả hai đều dừng ở bước có sẵn "Xin tham gia khóa học" sau khi tự đăng ký (dòng 606), nên các bước sau đó (gồm dòng 835) không chạy ở cả hai.
- `pr01-realstack.cjs` (cluster mới 55434): migrate + seed PASS. Dừng ở "existing PostgreSQL integration suite": 44 test PASS, 2 suite (`mcq-order.int-spec`, `classroom.int-spec`) không chạy được vì harness không cấp biến DB riêng cho chúng. Đây là giới hạn của harness với các suite API mới hơn; task này không đổi API.
- `lc03b-realstack.cjs`: **chưa chạy**, vì cần DB `clp_lc03b_test` đã chuẩn bị sẵn ở 55438.

Ảnh trước/sau (gitignored, trên máy): `artifacts/ui-taste-01/before/` (78), `after/` (104 ảnh, 0 lỗi, 0 tràn ngang), `after-extra/`, `compare/` (ghép trước|sau 1440 và 390).

## 5. Giới hạn / phát hiện

- **Review độc lập** (subagent chỉ đọc) có 1 HIGH, 5 MEDIUM. Đã sửa:
  - **H1:** trả lại selector gốc ở `core-realstack.cjs:835` (màn bài tập không có sidebar).
  - **M1:** logout khi đang mở công cụ giờ về form đăng nhập; "Tự học" đóng overlay trước.
  - **M2:** giáo viên bấm trang đang ở dưới overlay chỉ đóng overlay, không hỏi bỏ nháp, không reset khóa học.
  - **M4:** focus sau khi chọn mục menu, logout đóng menu để lỗi hiện ra, header bị ẩn và trang khóa cuộn khi menu mở.
  - **M5:** harness mở rộng.
  - **LOW:** `--c-line-strong` đạt ≥3.3:1 trên mọi nền; bỏ breakpoint 1100px; nav 14px theo thang chữ; `scroll-margin` 80px; header không còn hiện riêng khi mở công cụ trong khung.
- **M3 — cần PO xác nhận:** overlay trong khung (§2.4) cần vài handler/prop trình bày mới: `openDictionary`, `openTools`, `closeOverlay`, `overlay`/`overlayKey`/`onCloseOverlay`, `setToolsOpen(false)` khi logout. Mục §6 chỉ cho phép đổi className/markup/ARIA. Các handler này không gọi API và không đổi phân quyền, nhưng theo AGENTS.md §4 phải được PO ghi nhận như một sửa đổi hợp đồng. `meta description` trong `index.html` cũng nằm ngoài danh sách §6 (LOW).
- **Còn lại (LOW, chưa sửa):**
  - `main select`/`main textarea` rộng 100%;
  - `p[role='alert']` mang kiểu lỗi toàn cục;
  - lớp `clp-header--teacher` không còn style;
  - chưa có preload font Latin;
  - assertion màu cũ trong 3 harness trình bày (đã fail từ baseline) chưa cập nhật; cần reviewer đồng ý trước khi sửa.

## 6. Migration / config

Không có migration, không đổi schema, không đổi cấu hình hay secret.

## 7. Scope / contract có đổi không

**CÓ, nhỏ, chờ PO:** xem M3 ở mục 5. Ngoài ra KHÔNG.

## 8. Phát hành homelab (xuexihanyu.online) — 2026-12-05

Owner yêu cầu "deploy lên homelab" trong chat. Phát hành **chỉ web** theo `deploy/homelab/README.md`; API và DB giữ nguyên, không có migration.

- **Release:** `ui-taste-01-web-20261205t031834z`, nguồn là commit đã push `b5f23a6` (`claude/ui-taste-01-design-system`).
- **preflight:** PASS (web `sha256:38fa9a8f06c5` = `37a5a4a`, api `sha256:a7e4f662c23d`, migrations 12).
- **build:** PASS (web `sha256:0fffec626818`, 126 tài nguyên).
- **stage, rollout `--services web`, verify:** PASS.
- **`verify-public.cjs https://xuexihanyu.online`:** `PUBLIC_PASS`, 126 tài nguyên.
- **Rollback (chỉ image web):** `python3 release.py rollback /home/nam/apps/xuexihanyu-releases/ui-taste-01-web-20261205t031834z`. Lệnh này trả lại web `sha256:38fa9a8f06c5`.
- **Chưa kiểm:** luồng giáo viên và học viên bằng tài khoản thật trên production. Mới kiểm trang đăng nhập công khai (desktop và 390px, không có lỗi JS).
- **PR #4 vẫn chưa merge.** Production hiện chạy commit của nhánh PR, không phải nhánh release.
