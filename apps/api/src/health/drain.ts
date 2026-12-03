/**
 * S21 — dừng êm khi cập nhật không gián đoạn: nhận SIGTERM → /health trả 503 ("đang nghỉ") để Caddy thôi gửi yêu cầu mới
 * sang bản này → đợi DRAIN_MS → đóng cổng, chờ các yêu cầu đang chạy xong → thoát. Bản API còn lại phục vụ trong lúc đó.
 */
let draining = false
export const isDraining = () => draining
export const startDrain = () => {
  draining = true
}
