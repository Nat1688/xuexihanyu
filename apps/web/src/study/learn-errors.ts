/** M6: Vietnamese messages for Learn API failures. */
import { ApiError } from '../api/client';

export function learnError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'Không tìm thấy phiên học hoặc bạn không có quyền truy cập.';
    if (error.status === 409) return 'Câu này đã được trả lời. Đang tải câu tiếp theo…';
    if (error.status === 422 || error.status === 400) return 'Bài học chưa có mục phù hợp để học.';
  }
  return 'Không thể kết nối. Hãy thử lại; câu trả lời đã gửi sẽ không bị tính hai lần.';
}
