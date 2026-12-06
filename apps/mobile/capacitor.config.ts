import type { CapacitorConfig } from '@capacitor/cli'

/**
 * App iOS / Android (CR-052): đóng gói trang quản lý (apps/web → www/) và màn hình bán hàng (apps/pos → www/pos/)
 * vào 1 app. Dữ liệu nằm ở máy chủ cửa hàng — app hỏi địa chỉ lần đầu mở (apps/web/src/native).
 * Đổi `appId` thành mã riêng của cửa hàng TRƯỚC lần đầu đưa lên App Store / Play Store (đưa lên rồi thì không đổi được).
 */
const config: CapacitorConfig = {
  appId: 'vn.dvnn.banhang',
  appName: 'Bán hàng DVNN',
  webDir: 'www',
  // Giao diện trong app chạy ở https://localhost (Android) / capacitor://localhost (iOS) — API cho phép 2 địa chỉ này (CORS).
  android: { allowMixedContent: false },
  // iPhone: chừa chỗ tai thỏ / thanh trạng thái (giao diện chưa tự xử lý safe-area).
  ios: { contentInset: 'always' },
}

export default config
