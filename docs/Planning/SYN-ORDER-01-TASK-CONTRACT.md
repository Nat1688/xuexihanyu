# SYN-ORDER-01 — Đáp án đồng nghĩa và bài "Sắp xếp câu" (trang Hán ngữ tĩnh)

- **Checkpoint:** HANNGU-01 (trang `apps/web/public/han-ngu/index.html`).
- **Yêu cầu Owner (2026-12-11):** "rà soát lại 1 số từ có từ đồng nghĩa, chấp nhận nhiều phương án đồng nghĩa cho tôi, ngoài ra bổ sung thêm bài sắp xếp câu bằng tiếng trung"; trước đó: "1, số 1, một, 一 đều là nghĩa như nhau".

## Mục tiêu
1. Khi gõ nghĩa tiếng Việt (chế độ Kiểm tra), chấp nhận mọi nghĩa đồng nghĩa hợp lệ:
   - từng phần của nghĩa (tách bởi `,` `;` `/` hoặc "hoặc");
   - danh sách `alt` riêng của từ (`words[i][3].alt`);
   - với từ chỉ số: chữ số và "số …" (一 = "một" = "1" = "số 1" = "số một").
2. Câu trả lời tiếng Trung tự do: chữ số Hán và số Ả Rập tương đương (八点 = 8点).
3. Một từ lặp lại ở nhiều bài dùng cùng một nghĩa (thống nhất cách viết).
4. Thêm chế độ học "Sắp xếp câu" cho mỗi bài có dữ liệu: gom các bài sắp xếp sẵn có và câu ví dụ của từ vựng, tách thành 3 cụm quanh chính từ đang học.

## Trong phạm vi
- Dữ liệu JSON trong trang: nghĩa thống nhất, `alt`, `sort` (mục sắp xếp câu).
- JS trong trang: `checkVi`, `zhNum` trong `checkFree`, chế độ `order`, định tuyến `#/qN/bM/order`.
- Test `apps/web/test/home-hub.spec.tsx`.

## Ngoài phạm vi
- Cơ sở dữ liệu (learning_items, dictionary_entries), thẻ ghi nhớ và từ điển của ứng dụng chính: không đọc, không ghi, không migration. Việc gộp mục trùng trong cơ sở dữ liệu cần Owner cho phép đọc trước.
- Quyển 6 (chưa có câu ví dụ nên chưa có bài sắp xếp câu, và giữ dạng 3 trường).
- Không đổi tiến độ học đã lưu: khóa localStorage theo chữ Hán không đổi (`qNbM:chữ`), nên thay nghĩa không mất tiến độ.

## Tiêu chí chấp nhận
- Tổng số từ vẫn là 760; không trùng nghĩa trong một bài.
- "1", "số 1", "số một", "một" đều đúng với 一; "0" không được chấp nhận cho 不.
- Mỗi mục sắp xếp câu: ít nhất 3 cụm, ghép lại đúng câu gốc, chỉ có một trật tự tự nhiên (đã soát độc lập).
- Bài không có mục thì không hiện chế độ; vào thẳng `/order` thì quay về trang bài.
- Toàn bộ test web qua; xem trước trên trình duyệt không lỗi.

## Bảo mật / dữ liệu
Không có migration, không ghi cơ sở dữ liệu, không thêm dữ liệu cá nhân. Nội dung tự soạn.
