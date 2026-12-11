# HANNGU-01 — Gắn thư mục bản nghe và sách gốc trên homelab

Bước hạ tầng riêng, cần Owner duyệt và tự thực hiện (hoặc cho phép rõ ràng). Không đi cùng `release.py`: `rollout` dừng với `UNEXPECTED_COMPOSE_CHANGE` nếu compose khác ngoài image, nên volume phải có trước release hoặc làm thành một thay đổi riêng.

Không có bước này, `/han-ngu/media/*` trả 404 cho người đã đăng nhập (người chưa đăng nhập luôn nhận 401). Phần học từ vựng vẫn chạy bình thường.

## 1. Chép tệp (887 MB) lên homelab

Nguồn: thư mục `audio/` (91 MP3) và `sach/` (11 PDF) cạnh trang Hán ngữ của Owner. Đích đề xuất, ngoài thư mục release và ngoài volume database:

```
/home/nam/apps/xuexihanyu-media/han-ngu/audio/...
/home/nam/apps/xuexihanyu-media/han-ngu/sach/...
```

Quyền: thư mục `a+rx`, tệp `a+r` (nginx chạy user `nginx`, chỉ cần đọc). Không đặt tệp nào khác vào thư mục này.

## 2. Thêm volume chỉ đọc cho service `web`

Trong file compose override đang chạy trên server (và bản sao `deploy/homelab/compose.override.yaml`, giữ giống hệt):

```yaml
  web:
    volumes:
      - /home/nam/apps/xuexihanyu-media/han-ngu:/srv/han-ngu-media:ro
```

Hai file phải đổi cùng lúc: nếu server có volume mà bản trong repo không có (hoặc ngược lại), lần `release.py rollout` sau sẽ dừng với `UNEXPECTED_COMPOSE_CHANGE`.

Áp dụng bằng đúng chuỗi `-f` mà container đang dùng (đọc từ label `com.docker.compose.project.config_files`), chỉ cho service `web`; không động tới `db`, `api`, env hay volume database.

## 3. Kiểm tra

- Chưa đăng nhập: `curl -sI https://xuexihanyu.online/han-ngu/media/audio/cd/q1-01-1.mp3` → `401`.
- Đã đăng nhập (trình duyệt): mở một bài trong Giáo trình, bản nghe phát được, nút "Mở trang … sách gốc" mở PDF.
- `curl -sI https://xuexihanyu.online/han-ngu/media/` → `401` khi chưa đăng nhập, `403/404` khi đã đăng nhập (không liệt kê thư mục).

## Gỡ

Xóa dòng volume, áp dụng lại cho `web`. Tệp trên đĩa giữ nguyên hoặc xóa tùy Owner.

## Đã thực hiện (11/12/2026, Owner cho phép)

- Chép 102 tệp (91 MP3, 11 PDF, 887 MB) vào `/home/nam/apps/xuexihanyu-media/han-ngu/`; SHA-256 từng tệp khớp với nguồn. Thư mục 755, tệp 644.
- Sao lưu file override server thành `compose.override.yaml.bak-hanngu-20261211`, rồi thay bằng bản trong repo (SHA-256 `d12b080b…`, giống hệt). `docker compose config` trước/sau chỉ khác `services.web.volumes`.
- Tạo lại riêng `web` bằng chuỗi `-f` từ label container (`up -d --no-deps --no-build --pull never web`): healthy, cùng image, db/api không đổi; mount `ro`, user `nginx` đọc được, ghi bị từ chối.
- Ẩn danh: `/han-ngu/media/*` (kể cả thư mục và `%2e%2e`) trả 401.
