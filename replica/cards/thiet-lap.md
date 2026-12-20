# Thẻ tính năng: thiết lập

### T046 Thiết lập cửa hàng

Ưu tiên: should · mục API049 API050 API061 API062 TB098
Kích hoạt: bánh răng -> Thiết lập
Đường đi: SettingsPage -> GET / PUT /platform/settings (`SETTING_DEFS`)
Quy tắc: R01 thiết lập theo hệ thống hoặc chi nhánh; R02 `allow_negative_stock`, `shift_required`, VAT mặc định tắt; R03 sửa thiết lập hệ thống cần quyền ở mọi chi nhánh
Trạng thái: mặc định · đã đổi · không quyền
Tác động: settings; nhật ký có trước / sau
Ví dụ: bật `allow_negative_stock` ở chi nhánh 1: tồn 0 bán 1 -> tồn −1; chi nhánh 2 vẫn chặn
Bằng chứng: OBSERVED sổ đối chiếu mục H1 · OBSERVED apps/api/test/h14.int.test.ts · ASSUMED(D2) QĐ-03, QĐ-17

### T047 Người dùng, vai trò, phân quyền

Ưu tiên: should · mục API013 API014 API015 API016 API017 API018 và 21 mục khác
Kích hoạt: Thiết lập -> Người dùng, Vai trò
Đường đi: UsersPage, RolesPage -> /platform/users, roles, permissions
Quy tắc: R01 quyền theo vai trò từng chi nhánh + quyền lẻ; R02 chỉ cấp quyền trong phạm vi quyền mình có; R03 quyền khóa trên màn hình thì máy chủ cũng chặn
Trạng thái: danh sách · đang sửa · vượt phạm vi (chặn)
Tác động: user_branch_roles, role_permissions, user_permission_overrides; nhật ký
Ví dụ: quản lý chi nhánh 1 cấp vai trò ở chi nhánh 2 -> bị chặn; thu ngân gọi thẳng API báo cáo -> 403
Bằng chứng: OBSERVED sổ đối chiếu mục H2 · OBSERVED apps/api/test/cr050-phan-quyen.int.test.ts

### T049 Mẫu in, chọn mẫu khi in

Ưu tiên: should · mục API055 API056 API057 API058 API059 API060 và 1 mục khác
Kích hoạt: Thiết lập -> Mẫu in; nút In ở mọi chứng từ
Đường đi: PrintTemplatesPage -> /platform/print-templates; nút In hỏi chọn mẫu khi loại đó có từ 2 mẫu
Quy tắc: R01 tối đa 5 mẫu mỗi loại theo chi nhánh; R02 HTML mẫu qua `sanitizeTemplateHtml`, khung in sandbox; R03 13 loại mẫu kể cả Phiếu đặt hàng
Trạng thái: mẫu gốc · mẫu riêng · xem trước · chọn mẫu khi in
Tác động: print_templates; nhật ký
Ví dụ: hóa đơn có 2 mẫu (K80, A4) -> bấm In hiện 2 lựa chọn, mẫu mặc định đứng đầu
Bằng chứng: OBSERVED sổ đối chiếu mục H4 (KV-072) · OBSERVED packages/contracts/test/print.test.ts
