# Bàn giao: Study Set · Learn · Test · Mastery v2 · Báo cáo (M1–M9)

**Nhánh** `claude/quizlet-study-engine` (local, chưa push) · **Gốc** production `37a5a4a` · **HEAD** xem `git log` · **Ngày** 2026-11-28

Tài liệu này dành cho PO và người vận hành. Learn, Test, evidence v2 và mastery v2 **tắt mặc định**. Khi deploy mà không đặt biến môi trường mới nào, luồng học hiện tại (Today, giao bài luyện tập, mastery v1, evidence v1) giữ nguyên. Điều này đã được kiểm chứng ở mục 4.

Những thay đổi người dùng vẫn thấy khi mọi cờ đang tắt:
- Trình soạn bài có thêm "Thêm từ từ điển" (M3). Tính năng này không có cờ.
- Giáo viên có "Báo cáo bài học" trong trang lớp; học sinh có "Tiến độ bài học". Cả hai chỉ đọc.
- Form giao bài hiển thị lựa chọn Learn và Bài kiểm tra. Khi cờ tắt, server từ chối và giao diện báo lỗi. Đề xuất: bật cờ cùng lúc với việc hướng dẫn giáo viên, hoặc bổ sung ẩn lựa chọn trong một task riêng.
- Xoá lesson, item hoặc user còn lịch sử học bị từ chối (FK RESTRICT, M2c).
- Ghi nhận mastery sau mỗi câu trả lời nhanh hơn nhiều (M5).

## 1. Đã làm gì

| MS | Commit | Nội dung |
|---|---|---|
| M1 | `f431022` | Tách `SubmissionPipeline` dùng chung, không đổi hành vi |
| M2a | `ce818db` | Đọc và nhận evidence giữa các phiên bản schema (thu hồi xác định) |
| M2b | `b3f18d5` | Evidence v2: format, mode, context, activity, studySessionRef. Bật bằng `EVIDENCE_SCHEMA_VERSION` |
| M2c | `52b1629` | FK `ON DELETE RESTRICT` bảo vệ lịch sử câu hỏi và câu trả lời |
| M3 | `e4161d6` | Study Set = Lesson; thêm từ từ điển vào bài, đóng băng nội dung, ghi nguồn gốc |
| M4 | `2d4342d` | StudySession + Learn: MCQ rồi gõ đáp án; xong khi đúng 2 lần, trong đó ít nhất 1 lần gõ. Bật bằng `LEARN_ENABLED` |
| M5 | `8f8b015` | Mastery rule v2 (`MASTERY_RULE_VERSION`). Derive mỗi lần nộp còn 11 truy vấn cố định (trước đây 3N+7I+5). 30 học sinh nộp đồng thời: 30/30 |
| M6 | `11578f5` | Giao Learn theo hoạt động và lần giao (cả lớp hoặc từng em); hoàn thành tính theo từng assignment; UI Learn |
| M7 | `d364f2e` | Test cấu hình được: lưu nháp, nộp một lần, điểm dẫn xuất, chính sách chấm đóng băng. Bật bằng `TEST_ENABLED` |
| M8 | `61e746d` | Báo cáo lớp × mục từ, giao ôn tập theo mục yếu, tiến độ bài học của học sinh |
| M9 | (commit này) | Regression toàn bộ, diễn tập nâng cấp, công cụ replay mastery, tài liệu bàn giao |

Đặc tả và bằng chứng từng milestone nằm trong `specs/002`…`specs/011`. Log và ảnh chụp nằm ngoài repo, tại `XueXiHanyu-M0-evidence/`.

## 2. Migration (6, theo thứ tự)

| Migration | Loại | Ghi chú |
|---|---|---|
| `20261128100000_m2c_history_retention` | Đổi FK sang RESTRICT | Không mất dòng. Xoá lesson, item hoặc user còn lịch sử sẽ bị từ chối thay vì xoá dây chuyền |
| `20261128110000_m3_learning_item_sources` | Thêm bảng | Nguồn gốc từ điển của item |
| `20261128120000_m4_study_sessions` | Thêm bảng, enum và cột nullable | `study_sessions`; `exercise_sessions.study_session_id/position` |
| `20261128130000_m5_learning_events_item_index` | Thêm index | `(actor_id, learning_item_id, occurred_at, id)` |
| `20261128140000_m6_assignment_activity` | Thêm cột và đổi unique index | Dữ liệu cũ thành LESSON, cycle 1. CHECK đảm bảo LESSON luôn có cycle 1 |
| `20261128150000_m7_test_sessions` | Thêm cột và 2 CHECK | Nháp, chính sách chấm, token hoàn tất |

- **Diễn tập nâng cấp** (mục 4): áp dụng trong 1,2 giây trên dữ liệu mẫu; 31/31 bảng giữ nguyên checksum cột gốc.
- **Migration DICT-IMPORT bị hoãn** (`20261126100000_dictionary_internal_sources`) không nằm trong nhánh này. Thứ tự với nó đã được kiểm chứng ở M2c theo cả hai chiều.

## 3. Bật tính năng: thứ tự và cách quay lui

Mỗi bước là một thay đổi cấu hình rồi khởi động lại API. Chỉ chuyển sang bước tiếp theo khi bước trước đã ổn định trên staging.

| Bước | Cấu hình | Kiểm tra trước khi qua bước sau | Quay lui |
|---|---|---|---|
| 0 | Deploy, mọi cờ để trống | Biên bản P1–P5 sau deploy (M0); Today và giao bài cũ không đổi | Deploy lại `37a5a4a`. Migration chỉ thêm, nên schema mới vẫn tương thích ngược với code cũ trừ FK RESTRICT (chỉ ảnh hưởng thao tác xoá) |
| 1 | `EVIDENCE_SCHEMA_VERSION=2` | Event mới có `format/mode/context`; mastery v1 không đổi | Đặt lại về trống. Event v2 đã ghi vẫn đọc được ([1,2]) |
| 2 | Chạy shadow trên bản sao staging đã ẩn danh: `SHADOW_DATABASE_URL=… SHADOW_CONFIRM=OWNER_APPROVED_STAGING_COPY node scripts/mastery/mastery-shadow.cjs out.json` | `legacyEquivalence: PASS`; PO duyệt ma trận chuyển trạng thái | — (chỉ đọc) |
| 3 | `MASTERY_RULE_VERSION=2`, sau đó `REPLAY_CONFIRM=APPLY_MASTERY_REPLAY node scripts/mastery/mastery-replay.cjs --rule=2 --apply` (chạy thử trước, không có `--apply`) | Projection đều có `rule_version=2`; số lỗi bằng 0 | Đặt `MASTERY_RULE_VERSION` trống rồi replay `--rule=1 --apply`. Đã kiểm chứng: tái tạo đúng checksum v1 |
| 4 | `LEARN_ENABLED=true` (yêu cầu bước 1) | Giáo viên giao Learn; học sinh học hết phiên; báo cáo hiển thị | Tắt cờ: mọi route Learn trả 404, giáo viên không giao được Learn mới, dữ liệu vẫn giữ |
| 5 | `TEST_ENABLED=true` (yêu cầu bước 1) | Giao Test; học sinh làm, tải lại trang thấy nháp, nộp, thấy điểm | Tắt cờ: route Test trả 404, dữ liệu vẫn giữ |

**Không** dùng `MasteryService.rebuild()` toàn cục khi đang có học sinh, vì lệnh này xoá cả bảng và không lấy lock. Luôn dùng replay theo từng học sinh.

## 4. Bằng chứng M9 (2026-11-28, PG17 cô lập trên máy trạm)

| Hạng mục | Kết quả |
|---|---|
| format, lint, typecheck, build, secret-scan | PASS |
| Unit API | 969/969 |
| Unit Web | 143/143 |
| Integration (PG17, DB mới) | 112/112, 19 suite, không skip |
| Harness trình duyệt dùng API giả lập (12) | Giống baseline `37a5a4a`: 6 pass, 6 fail có sẵn (ink-interface, lesson-import, student-dashboard, teacher, teacher-dashboard, vi01). learning-tools vốn chập chờn, lần này pass |
| Harness realstack cũ (3) | Đều lỗi **giống hệt** khi chạy trên `37a5a4a` pristine, tức là lỗi có sẵn: CORE-01 dừng ở bước soạn khoá học qua GUI; LC-03C chờ `/availability`; PR-01 có 2 suite cần DB riêng mà harness không cấp. Ở bước suite của PR-01, HEAD chạy 82/82 test, pristine 44/44 |
| Harness realstack mới `learn-realstack.cjs` | **11/11**: Learn, Test, báo cáo, ôn tập có mục tiêu, tiến độ (API thật + Chrome) |
| Diễn tập nâng cấp | PASS (chi tiết bên dưới) |
| Replay mastery v1 → v2 → v1 | Checksum projection v1 trùng khớp sau khi quay lui |

**Chi tiết diễn tập nâng cấp:**
- Dựng DB ở schema `37a5a4a`. Dữ liệu do chính code production `37a5a4a` sinh ra: seed DS-01, duyệt khoá học, 16 lượt Today với evidence v1 và mastery v1.
- Chạy `prisma migrate deploy` bằng HEAD: 6 migration mới, mất 1,2 giây.
- 31/31 bảng giữ nguyên checksum cột gốc. Assignment cũ có `LESSON`/1. Completion của assignment cũ khớp 6/6.
- Khởi động API HEAD với cờ mặc định rồi gọi qua HTTP:
  - Today 200, nộp bài 200;
  - Learn 404, Test 404;
  - tiến độ bài học 200, báo cáo giáo viên 200;
  - giao Learn khi cờ tắt bị từ chối (400);
  - evidence mới vẫn v1 `{outcome}`, mastery vẫn rule 1.

## 5. Giới hạn đã biết

- Ngưỡng mastery v2, ngưỡng "Cần ôn" và các tham số Learn/Test là giả định sư phạm đã được PO duyệt, nhưng chưa được giáo viên kiểm chứng trên lớp thật.
- Test: trọng số câu cố định là 1; chưa có điểm sàn để tính hoàn thành; chưa có đồng hồ ngắn hơn 24 giờ; distractor MCQ chưa loại các đáp án chấp nhận thêm.
- Báo cáo: tối đa 200 học viên mỗi lớp. Lớp đông hơn thì báo cáo ghi rõ là chỉ gồm 200 học viên ghi danh sớm nhất. Chưa có xuất CSV/PDF.
- Giao bài cho cả lớp từ chối lớp có hơn 200 học viên (lỗi 400); khi đó giáo viên chọn học viên cụ thể (tối đa 200 mỗi lần).
- Đáp án chấp nhận thêm của Test phải ghi theo từng trường trong `learning_items.reference.acceptedAnswers`, ví dụ `{ "meaning": ["chào bạn"], "simplified": ["妳好"] }`. Danh sách phẳng bị bỏ qua vì không biết thuộc trường nào.
- Test hết giờ được chấm từ bản nháp khi học sinh mở lại hoặc bấm nộp. Trước đó giáo viên thấy "Hết giờ, chưa chấm".
- Mỗi bài Test được giao là một lần làm: mở lại luôn hiện đúng bài đó (kết quả, hoặc chấm bản nháp nếu đã hết giờ). Muốn cho làm lại thì giáo viên "Giao lại thành lần mới". Test tự luyện (không giao) vẫn cho làm bài mới sau khi nộp.
- Bản nháp Test được lưu tuần tự theo từng câu (yêu cầu sau chờ yêu cầu trước), câu gõ được lưu sau khoảng 0,6 giây ngừng gõ, khi rời ô, trước khi nộp và khi đóng hoặc tải lại trang (`keepalive`, kèm bản sao trong sessionStorage). Nếu tab bị đóng hẳn khi mất mạng thì phần vừa gõ có thể vẫn mất.
- Giao diện chưa biết trạng thái cờ, nên lựa chọn Learn và Test vẫn hiển thị khi cờ tắt (server từ chối).
- Một state mastery chung cho mọi năng lực (chưa tách nghĩa và pinyin).
- Chưa đo độ trễ end-to-end trên homelab; mới có benchmark derive trên máy trạm (M5).
- `prisma migrate diff` cho thấy một số lệch có sẵn từ trước M1, không liên quan đến thay đổi này: thứ tự index ở `dictionary_*`, default `updated_at` ở `teacher_notes`/`teaching_classes`.
- Các harness trình duyệt và realstack cũ cần được sửa riêng. Chúng lỗi ngay trên bản production hiện tại.
- Thư mục dữ liệu tạm của harness còn trên máy trạm, có thể xoá: `C:\Users\admin\Documents\XueXiHanyu-M9-pr01-*`, `XueXiHanyu-M0-pg17-lc03b`, `.core-demo/` trong hai worktree.

## 6. Cần PO quyết định hoặc cho phép

1. **Push nhánh và mở PR** vào `main` để review độc lập (AGENTS.md §3: REVIEW → FIX → RE-REVIEW).
2. **Deploy lên staging** (homelab, bước 0 của mục 3) và lập biên bản P1–P5.
3. **Bản sao staging đã ẩn danh** để chạy shadow (bước 2). Sau đó duyệt kích hoạt mastery v2 (bước 3).
4. Lịch bật Learn (bước 4) và Test (bước 5) cho lớp thí điểm.
5. Hướng xử lý migration DICT-IMPORT đang hoãn.

Chưa thực hiện bất kỳ việc nào sau đây: push, merge, deploy, thay đổi production, rebuild mastery production.
