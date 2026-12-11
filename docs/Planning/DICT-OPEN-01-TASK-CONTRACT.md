# DICT-OPEN-01 — Mở toàn bộ từ điển cho người đã đăng nhập

Ngày 11/12/2026. Checkpoint: sau HANNGU-01 (web) / DICT07-P (API `dictpub-20261126T132010Z`).

## Quyết định của Owner

Sau khi được giải thích rằng người học chỉ thấy mục từ PUBLISHED + VERIFIED + mọi nguồn CONFIRMED
(nên từ điển đang trống), Owner chọn **"Sửa code hiển thị hết"** thay vì tự xuất bản từng nhóm.
Owner chấp nhận rằng nội dung chưa hiệu đính và nguồn chưa xác nhận quyền sẽ hiển thị cho mọi
tài khoản đã đăng nhập (ADMIN/TEACHER/STUDENT). Khách chưa đăng nhập vẫn bị chặn (401).

## Mục tiêu

Người đã đăng nhập tra cứu được toàn bộ từ điển nội bộ đã nhập.

## Trong phạm vi

- `DictionaryRepository.visibility(false)` (điều kiện chung cho search, detail, categories, báo lỗi
  và version cache của người học):
  - `publication IN ('PUBLISHED','INTERNAL')` — bỏ yêu cầu PUBLISHED và VERIFIED;
  - nguồn chỉ loại khi `rights='DENIED'` (trước: mọi nguồn phải CONFIRMED);
  - giữ nguyên: phải có nguồn gốc nghĩa (sense origin) và thuộc nhóm đang hoạt động.
- Web: người học thấy nhãn **"Chưa hiệu đính"** trên mục chưa VERIFIED (danh sách và chi tiết);
  câu báo trống không còn nói "đã được duyệt".
- Test: unit `dictionary-learner-visibility.spec.ts`; harness PostgreSQL 17 tạm
  `deploy/dictionary/learner-visibility.cjs`.

## Ngoài phạm vi

- Không migration, không đổi schema, không ghi DB production, không đổi trạng thái publication,
  verification hay rights của dữ liệu thật.
- Không đổi auth/RBAC/CSRF, rate limit, endpoint ADMIN, quy trình xuất bản DICT07 (vẫn dùng được).
- Không mở từ điển cho khách chưa đăng nhập.
- Harness DICT07 cũ (`disposable.cjs`, `publication-acceptance.cjs`) mã hóa quy tắc cũ (mục nội
  bộ trả 404 cho học viên, gỡ xuất bản làm học viên không thấy); chưa sửa vì cần tệp corpus riêng
  của Owner. Ghi nhận là giới hạn; cập nhật khi chạy lại harness đó.

## Bảo mật / dữ liệu

- Rủi ro chấp nhận bởi Owner: hiển thị bản dịch chưa hiệu đính và nội dung từ nguồn chưa xác nhận
  quyền cho người đã đăng nhập. Owner vẫn có thể ẩn một nguồn bằng cách đặt quyền `DENIED`, hoặc
  ẩn một nhóm bằng cách tắt nhóm.
- "Gỡ xuất bản" (PUBLISHED→INTERNAL) **không còn ẩn** mục khỏi người học.
- Đọc từ điển không tạo learning records.

## Tiêu chí chấp nhận

1. Người học thấy mục INTERNAL/UNVERIFIED từ nguồn UNKNOWN (search, detail, categories).
2. DRAFT/ARCHIVED, nguồn DENIED, nhóm không hoạt động vẫn bị ẩn với người học.
3. ADMIN management view không đổi.
4. Full API/web test, lint, typecheck PASS; review độc lập APPROVE.
5. Triển khai API chỉ sau khi Owner duyệt; rollback = `release.py rollback` về `dictpub-20261126T132010Z`.
