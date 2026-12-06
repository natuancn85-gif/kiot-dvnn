/**
 * CR-054: hủy / sửa chứng từ đã hoàn thành — ngoài quyền "Hủy" của từng loại còn cần 1 trong 3 quyền hủy do Chủ cửa hàng cấp
 * (Chủ cửa hàng luôn có). Dùng `s.can(DOC_CANCEL)` để ẩn nút Hủy / Sửa với người không được hủy.
 */
export const DOC_CANCEL =
  'platform.doc_cancel.own_shift|platform.doc_cancel.within_7_days|platform.doc_cancel.any_age'
