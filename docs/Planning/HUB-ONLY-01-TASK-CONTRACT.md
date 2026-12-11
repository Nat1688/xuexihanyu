# HUB-ONLY-01 — Chỉ giữ khung 3 mục sau đăng nhập

## Quyết định của Owner (11/12/2026)
- "Tôi muốn bỏ logic cũ đi, chỉ phát triển theo khung sườn tôi vừa cho bạn làm thôi."
- Phạm vi chọn: **Ẩn hết, chỉ giữ 3 mục** (Hán ngữ, Công cụ học tập, Từ điển). Code và dữ liệu cũ giữ nguyên để có thể quay lại.
- Admin: **giữ nhập/quản lý từ điển**; các màn quản trị khác ẩn.

## Mục tiêu
Sau đăng nhập, mọi tài khoản chỉ thấy trang chủ 3 mục. Không còn lối vào giao diện tới:
Hôm nay / tự học / bài tập / kết quả, xem trước bài học, Lớp học của tôi, Không gian giáo viên,
tuyển sinh, lớp học & giao bài, nhập bài học (curriculum).

## Trong phạm vi
- `apps/web/src/App.tsx`: chỉ còn các bước `boot | home | login`; lớp phủ Công cụ và Từ điển.
  Liên kết `#dang-nhap`/`#khong-gian` → đăng nhập (khách) hoặc trang chủ (đã đăng nhập).
  Dọn khoá tiếp tục bài tập cũ trong sessionStorage.
- `apps/web/src/home/HomeHub.tsx`: khi đã đăng nhập hiện **Đăng xuất**; thẻ Từ điển có thêm
  **Tiếng Trung chuyên ngành**; tài khoản ADMIN có thêm **Quản lý từ điển** (chế độ `admin` sẵn có).
- `apps/web/public/han-ngu/index.html`: khi đã đăng nhập, nút góc trên ghi "Trang chủ" trỏ về `/`.
- Cập nhật kiểm thử đơn vị liên quan.

## Ngoài phạm vi
- Không xoá code module cũ (web hoặc API), không xoá route API, không migration, không ghi DB.
- Không đổi phân quyền phía server: API cũ vẫn tồn tại và vẫn được kiểm quyền như trước
  (ẩn giao diện không phải là phân quyền — chỉ là bỏ lối vào).
- Không sửa bộ kiểm thử trình duyệt cũ (`*-browser.cjs`) cho các màn đã ẩn; chúng sẽ lỗi thời
  và được ghi là hạn chế.

## Rủi ro
- Học viên/giáo viên đang có lớp, bài được giao sẽ không còn thấy chúng trên giao diện.
  Dữ liệu vẫn còn trong DB; quay lại bằng rollback bản phát hành.
- Bài tập đang làm dở bị bỏ qua (không mất dữ liệu đã nộp).

## Tiêu chí chấp nhận
1. Khách: trang chủ 3 mục + Đăng nhập; đăng nhập xong về trang chủ (hoặc quay lại `/han-ngu/`,
   hoặc mở Từ điển nếu đi từ "Đăng nhập để tra từ").
2. Đã đăng nhập (mọi vai trò): chỉ trang chủ 3 mục, Công cụ, Từ điển (tra cứu, chuyên ngành);
   có Đăng xuất. Không có chữ "Lớp học", "giáo viên", "Hôm nay" trên giao diện.
3. ADMIN thấy "Quản lý từ điển" và mở được chế độ quản trị từ điển; người khác không thấy nút.
4. Tải lại trang khi đã đăng nhập → trang chủ.
5. lint, typecheck, kiểm thử web xanh; review độc lập APPROVE.

## Kiểm thử bắt buộc
- Unit: HomeHub (khách / đã đăng nhập / admin), App boot render.
- `npm run lint`, `npm run typecheck`, `npm test` trong `apps/web`.
