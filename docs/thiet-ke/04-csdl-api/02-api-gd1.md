# Danh sách API — Giai đoạn 1

- Phiên: S01 · Ngày: 29/11/2026 · Trạng thái: **BẢN NHÁP — chờ duyệt** (đóng băng cùng `01-csdl-gd1.md`)
- Quy ước chung: hợp đồng tích hợp mục 5 (đường dẫn, header, phân trang, lỗi), mục 6 (mã lỗi), mục 8 (khóa quyền). Không nhắc lại ở đây.
- Kiểu trong DTO: `Money`, `Qty`, `UnitPrice`, `UnitCost`, `Value4`, `Ratio` = **chuỗi số** (`"125000"`, `"0.335"`); `Id` = UUID chuỗi; `Time` = ISO-8601 có múi giờ; `Date` = `YYYY-MM-DD`.
- Mọi API theo chi nhánh cần header `X-Branch-Id`; lệnh tạo / hoàn thành / hủy / sửa chứng từ cần `Idempotency-Key`.
- Cột **Quyền**: khóa `<module>.<tài-nguyên>.<hành-động>` khai trong `contracts/permissions.ts`. `—` = chỉ cần đăng nhập. `(owner)` = chỉ Chủ cửa hàng.
- **Lát** = lát cắt dọc làm endpoint (QĐ-12).

---

## 0. Mẫu lệnh chứng từ (áp cho mọi `<docs>` dưới đây)

| Lệnh | Đường dẫn | Ghi chú |
|---|---|---|
| Danh sách | `GET /<docs>?from&to&status&q&cursor&limit` | lọc thêm theo từng loại |
| Chi tiết | `GET /<docs>/:id` | kèm dòng, thanh toán, lịch sử |
| Tạo phiếu tạm | `POST /<docs>` `{ action: "draft", … }` | |
| Tạo và hoàn thành | `POST /<docs>` `{ action: "complete", … }` | ghi sổ |
| Sửa phiếu tạm | `PUT /<docs>/:id` + `If-Match: <updatedAt>` | S21: `updatedAt` lấy từ GET chi tiết (PUT trả `updatedAt` mới); phiếu đã được người khác lưu sau đó → 409 `VERSION_CONFLICT`; không gửi → không kiểm. Đã làm: phiếu nhập, chuyển hàng, xuất hủy, xuất nội bộ |
| Hoàn thành phiếu tạm | `POST /<docs>/:id/complete` | |
| Hủy | `POST /<docs>/:id/cancel` `{ reason, cancelLinkedVouchers }` | QĐ-11 = B |
| Sửa chứng từ đã hoàn thành | `POST /<docs>/:id/replace` `{ … }` | hóa đơn → `.01`; phiếu nhập → giữ mã |
| Sao chép | `POST /<docs>/:id/copy` | → phiếu tạm mới |
| Sửa thông tin chung | `PATCH /<docs>/:id/info` `{ note, handledBy }` | không ghi sổ |
| In | (S16) điền mẫu **ở trình duyệt**: `GET /api/v1/platform/print-templates/resolve?docType&paperSize&templateId` lấy mẫu + dữ liệu chi tiết chứng từ đã có → `renderTemplate` (`@kiot/contracts`) | HTML |
| Xuất file | `GET /<docs>/export?…&detail=true` | xlsx |

Kết quả lệnh ghi sổ: `PostResult = { docId: Id, code: string, status: string, warnings: Warning[] }`.
Mã lỗi hay gặp: `VALIDATION_FAILED`, `DOC_STATUS_INVALID`, `VERSION_CONFLICT`, `PERIOD_LOCKED`, `CANCEL_NOT_ALLOWED_AGE`, `STOCK_INSUFFICIENT`, `EINVOICE_ISSUED`.

DTO dòng hàng dùng chung:
```ts
LineInput      { productId: Id; qty: Qty; unitPrice?: UnitPrice; lineDiscount?: Money; lineDiscountRatio?: Ratio; note?: string; lotId?: Id }
LineView       extends LineInput { id: Id; lineNo: number; productCode; productName; unitName; conversionValue: Qty; baseQty: Qty;
                 lineAmount: Money; unitCost?: UnitCost /* chỉ khi có quyền cost.view */ }
```

---

## 1. `platform` — Lát 1 (S05)

### 1.1 Đăng nhập, phiên
| Method | Đường dẫn | Mô tả | Quyền |
|---|---|---|---|
| POST | `/api/v1/auth/login` | `{ username, password, deviceCode? }` → `{ accessToken, refreshToken, user, branches[] }` | — (không cần token) |
| POST | `/api/v1/auth/refresh` | đổi token | — |
| POST | `/api/v1/auth/logout` | | — |
| GET | `/api/v1/auth/me` | user + chi nhánh làm việc + quyền theo chi nhánh đang chọn; S21: `twoFactorRequired` (Chủ cửa hàng chưa bật 2FA mà máy chủ bắt buộc) | — |
| POST | `/api/v1/auth/2fa/setup`, `/verify` | 2FA | — |
| — | (S21) sai mật khẩu / mã 2FA 5 lần trong 15 phút (tính từ lần đăng nhập đúng gần nhất) | `login` → 429 `LOGIN_LOCKED` `details.retryAfterMinutes` | — |
| — | (S21) `OWNER_2FA_REQUIRED=1`: Chủ cửa hàng chưa bật 2FA | mọi route trừ `logout`, `me`, `2fa/*`, `password` → 403 `TWO_FACTOR_SETUP_REQUIRED` | — |
| POST | `/api/v1/auth/password` | `{ currentPassword, newPassword }` — tự đổi mật khẩu; phiên khác bị đăng xuất (CR-003) | — |
| GET | `/api/v1/time` | giờ máy chủ (máy bán đo lệch đồng hồ) | — |

### 1.2 Người dùng, vai trò
| Method | Đường dẫn | Quyền |
|---|---|---|
| GET/POST | `/api/v1/platform/users` | `platform.user.view` / `.create` |
| GET/PUT | `/api/v1/platform/users/:id` | `.view` / `.update` |
| POST | `/users/:id/copy`, `/users/:id/deactivate`, `/users/:id/activate`, `DELETE /users/:id` | `.create` / `.update` / `.delete` |
| PUT | `/users/:id/branch-roles` `[{ branchId, roleId, overrides: [{ key, granted }] }]` → đăng xuất user đó | `platform.user.permission` |
| PUT | `/users/:id/access-windows`, `/users/:id/product-groups` | `platform.user.permission` |
| GET/POST/PUT/DELETE | `/api/v1/platform/roles`, `/roles/:id` | `platform.role.*` |
| GET | `/api/v1/platform/permissions` | cây quyền từ contracts | `platform.role.view` |

DTO: `UserDto { id, username, displayName, phone?, email?, status, isOwner, branchRoles: { branchId, roleId, roleName }[] }`.

### 1.3 Chi nhánh, kho, máy bán
| Method | Đường dẫn | Quyền |
|---|---|---|
| GET/POST | `/api/v1/platform/branches` (tạo chi nhánh → tự tạo kho mặc định + quỹ tiền mặt) | `platform.branch.view` / `.create` |
| PUT | `/branches/:id`, `POST /branches/:id/deactivate`, `POST /branches/:id/activate` | `.update` |
| PUT | `/branches/:id/lock-date` `{ lockDate }` | (owner) `platform.period_lock.manage` |
| GET/POST/PUT | `/api/v1/platform/warehouses`, `/warehouses/:id` (xóa chỉ khi tồn = 0) | `platform.warehouse.*` |
| GET/POST | `/api/v1/platform/devices` (đăng ký máy bán → cấp mã `M…`) | `platform.device.manage` |
| POST | `/devices/:id/revoke` | `platform.device.manage` |

### 1.4 Thiết lập, nhật ký, mẫu in, thông báo
| Method | Đường dẫn | Quyền |
|---|---|---|
| GET | `/api/v1/platform/settings?scope&branchId` | — (chỉ đọc khóa cần cho giao diện) |
| PUT | `/api/v1/platform/settings` `[{ scope, branchId?, key, value }]` | `platform.settings.update` |
| GET | `/api/v1/platform/audit-logs?entityType&entityId&userId&from&to` | `platform.audit.view` |
| GET/POST/PUT | `/api/v1/platform/print-templates`, `/:id`, `POST /:id/reset` | `platform.print_template.manage` |
| GET | `/api/v1/platform/print-templates/resolve?docType&paperSize?&templateId?` → `{ id \| null, name, paperSize, html, builtin }` — mẫu riêng chi nhánh > dùng chung > mẫu gốc (S16) | đăng nhập |
| GET | `/api/v1/platform/notifications?unread`, `POST /:id/read`, `POST /read-all` | — |

---

## 2. `catalog` — Lát 1 (S07)

| Method | Đường dẫn | Mô tả | Quyền |
|---|---|---|---|
| GET/POST/PUT/DELETE | `/api/v1/catalog/categories`, `/:id` | cây 3 cấp; chỉ xóa nhóm rỗng | `catalog.category.*` |
| GET/POST/PUT/DELETE | `/api/v1/catalog/brands`, `/shelves` | | `catalog.product.update` |
| GET | `/api/v1/catalog/products?q&categoryId&brandId&type&status&warehouseId&stock=` | danh sách (kèm tồn theo kho nếu `warehouseId`) | `catalog.product.view` |
| POST | `/api/v1/catalog/products` | tạo hàng + đơn vị quy đổi + thuộc tính + mã vạch (tồn đầu: phiếu kiểm kho đầu kỳ — S14, CR-004) | `catalog.product.create` |
| GET/PUT | `/products/:id` | | `.view` / `.update` |
| POST | `/products/:id/deactivate` `{ branchIds? }`, `/activate` | ngừng kinh doanh toàn hệ thống / theo chi nhánh | `catalog.product.update` |
| DELETE | `/products/:id` | chặn khi tồn ≠ 0 | `catalog.product.delete` |
| POST | `/products/import?duplicate=STOP\|REPLACE_NAME` (multipart, trường `file`) → `{ created, updated, rows }` — chạy ngay trong 1 giao dịch, lỗi → `VALIDATION_FAILED` + `details.errors[{row, message}]`, không ghi dòng nào (CR-004); `GET /products/import-template` | `catalog.product.import` |
| GET | `/products/export` | | `catalog.product.export` |
| GET | `/products/:id/stock` | tồn theo chi nhánh/kho (chỉ chi nhánh được phân quyền) | `catalog.product.view` |
| GET | `/products/:id/stock-card?warehouseId&from&to&cursor` | thẻ kho (qua `StockQuery.stockCard`) + `partnerName`, `txnPrice` (vòng 6); `/products/:id/stock` liệt kê mọi kho chi nhánh được xem + `customerOrdered` | `catalog.product.view` |
| — | in tem (S16): màn hình Hàng hóa chọn hàng + số tem → mẫu `TEM` điền ở trình duyệt, mã vạch Code 128 SVG — không cần API riêng | | `catalog.product.print_label` (ẩn nút) |
| GET | `/api/v1/catalog/lookup?code|barcode|q` | tìm nhanh khi quét / gõ (màn hình bán, phiếu) | `catalog.product.view` |
| GET/POST/PUT/DELETE | `/api/v1/catalog/price-books`, `/:id` | công thức, phạm vi, làm tròn, chống vòng lặp, ≤ 2 cấp | `catalog.price_book.*` |
| GET/PUT | `/price-books/:id/items?q&categoryId&belowCost&onlyInBook` / `[{ productId, price \| null }]` (`:id` = `GENERAL` → bảng giá chung; `null` = bỏ hàng khỏi bảng) | | `.view` / `.update` |
| POST | `/price-books/:id/items/add` `{ productIds? , categoryId?, all? }` (giá theo công thức / giá chung) · `/price-books/:id/apply-formula` `{ addMissing?, costBranchId? }` | | `.update` |
| POST | `/price-books/:id/items/import`, `GET /price-books/export?ids` | (chưa làm — S17 cùng xuất Excel báo cáo) | `.import` / `.export` |
| GET | `/api/v1/catalog/price-books/compare?ids=a,b,…(≤5)` | xem song song | `.view` |
| PUT | `/api/v1/catalog/user-device-prefs` `{ deviceId, lastPriceBookId }` | lưu bảng giá vừa dùng | — |

DTO chính:
```ts
ProductDto   { id; code; barcode?; name; fullName; type: 'GOODS'|'SERVICE'|'COMBO'; categoryId; brandId?;
               masterUnitId?; unitName; conversionValue: Qty; basePrice: UnitPrice; allowsSale; status;
               vatRateSale?: Ratio; isLotTracked; isSerialTracked; minQty?: Qty; maxQty?: Qty;
               units: { id; unitName; conversionValue: Qty; basePrice: UnitPrice; barcode? }[];
               attributes: { name; value }[]; barcodes: string[];
               cost?: UnitCost /* cost.view */; lastPurchasePrice?: UnitPrice /* purchasing.price.view */ }
CreateProductInput { …ProductDto trừ id/units; units?: { unitName; conversionValue; basePrice; barcode?; code? }[];
                     openingStock?: { warehouseId; qty: Qty; unitCost: UnitCost }[] }
PriceBookDto { id; name; startAt?; endAt?; status; baseSource?; basePriceBookId?; formulaLevel; formulaType?; formulaValue?;
               rounding; autoUpdate; autoAddProducts; outsideRule; isUpdating; scopes: { type; id }[] }
```

---

## 3. `partners` — Lát 1 (NCC, S08) · Lát 2 (khách, S10)

| Method | Đường dẫn | Mô tả | Quyền | Lát |
|---|---|---|---|---|
| GET/POST | `/api/v1/partners/suppliers` | chỉ NCC chi nhánh đang làm (trừ khi có quyền xem chi nhánh khác + `?branchId`) | `partners.supplier.view` / `.create` | 1 |
| GET/PUT/DELETE | `/suppliers/:id`; `POST /:id/deactivate`, `POST /:id/activate` | xóa = ẩn (tên thêm `{DEL}`, SĐT được dùng lại) | `.view` / `.update` / `.delete` | 1 |
| GET | `/suppliers/:id/history`, `/suppliers/:id/debt` (sổ + chứng từ còn nợ) | | `partners.supplier.debt.view` | 1 |
| POST | `/suppliers/import`, `GET /suppliers/export` | import chạy ngay, 1 giao dịch: có lỗi → `VALIDATION_FAILED` + `details.errors[{row,message}]`, không ghi dòng nào → `{ created, updated }` | `.import` / `.export` | 1 |
| GET/POST/PUT/DELETE | `/api/v1/partners/supplier-groups` | DELETE còn NCC → `ENTITY_IN_USE` trừ khi `?confirm=true` (CR-044) | `partners.supplier.update` | 1 |
| GET/POST | `/api/v1/partners/customers` | `DUPLICATE_PHONE` trong cùng chi nhánh; `?branchId=<id>|ALL` cần quyền xem chi nhánh khác; `?withDebt=true`; vòng 6 (CR-026): `sort=created` (mặc định) `|code|name`, `createdFrom/To`, `birthMonth`, `gender`, `type`, `debtFrom/To`, `netFrom/To`, trang đầu `total` + `sums`; import / export như NCC | `partners.customer.view` / `.create` | 2 |
| GET/PUT/DELETE | `/customers/:id`; `/:id/deactivate` | | | 2 |
| GET | `/customers/:id/history`, `/:id/debt`, `/:id/analysis` | | `partners.customer.debt.view` | 2 |
| GET | `/api/v1/partners/customers/search-for-sale?q` | tìm cho màn hình bán (tên, mã, SĐT; chỉ chi nhánh đang làm) → nợ, hạn mức, cờ quá hạn, nhóm | `sales.invoice.create` | 2 |
| GET/POST/PUT/DELETE | `/api/v1/partners/customer-groups`, `/:id`; `GET/POST /:id/members` (`{ add, remove }`, `?removed=true` = đã gỡ tay); `POST /preview` (đếm khách khớp điều kiện); `POST /:id/recompute` | điều kiện: `{ field, op, value }[]`, field ∈ invoiceCount, totalNet, totalInvoiced, debt, points, totalPoints, age, birthMonth, gender, area, type | `partners.customer_group.*` | 2 |
| GET | `/api/v1/partners/debt-aging?partnerType&branchId&asOf` | tuổi nợ theo từng chứng từ | `report.debt.view` | 2 |

DTO:
```ts
SupplierDto { id; code; branchId; name; phone?; email?; address?; taxCode?; groupId?; paymentTermsDays?; status;
              debt: Money; unallocatedCredit: Money }
CustomerDto { id; code; branchId; name; phone?; type; birthDate?; gender?; taxCode?; ownerUserId?; groupIds: Id[];
              debtLimit?: Money; debtDaysLimit?: number; debt: Money; unallocatedCredit: Money; points: string; status }
OpenDocDto  { docType; docId; code; txnTime; side: 'DEBIT'|'CREDIT'; original: Money; remaining: Money; ageDays: number }
// S08: GET /suppliers/:id/debt → { debt; unallocatedCredit; openDocuments: OpenDocDto[] }
//      GET /suppliers/:id/history → Page<{ id; txnTime; docType; docId; docCode; amountChange; balanceAfter; isReversal }>
```

---

## 4. `cashbook` — Lát 1 (S08)

| Method | Đường dẫn | Mô tả | Quyền |
|---|---|---|---|
| GET/POST/PUT | `/api/v1/cashbook/funds`, `/:id` | quỹ tiền mặt / ngân hàng / ví; chi nhánh dùng | `cashbook.fund.manage` |
| GET | `/api/v1/cashbook/funds/:id/summary?branchId&from&to` · `/api/v1/cashbook/summary?fundIds&branchId&from&to` (nhiều quỹ, trống = mọi quỹ của chi nhánh) | đầu kỳ, tổng thu, tổng chi, tồn quỹ (từ `fund_daily`); `from`/`to` = ngày `YYYY-MM-DD`, mặc định đầu tháng → hôm nay | `cashbook.fund.view` |
| GET | `/api/v1/cashbook/vouchers?fundId\|fundIds&from&to&direction&typeId&q&branchId&status&businessResult&createdBy&partnerType&cursor&limit` | (lọc trạng thái / hạch toán / người tạo / đối tượng: vòng 6) sổ quỹ (cả phiếu tự động và tay, gồm phiếu đảo — `isReversal`, cùng chiều phiếu gốc, tính âm); `branchId` khác chi nhánh đang làm cần quyền ở chi nhánh đó | `cashbook.fund.view` (theo quỹ) |
| — | `/api/v1/cashbook/cash-docs` | **mẫu lệnh chứng từ** (mục 0) cho phiếu thu/chi tay PT/PC; `replace` = hủy + lập lại | `cashbook.receipt.create` / `cashbook.payment.create` / `cashbook.voucher.cancel` |
| POST | `/api/v1/cashbook/cash-docs/fund-transfer` `{ fromFundId, toFundId, amount, note }` | chuyển quỹ trong chi nhánh → 1 chứng từ PC có 2 dòng sổ quỹ (chi quỹ đi, thu quỹ đến), hủy cùng nhau; không sửa (hủy rồi lập lại). `toBranchId` → GĐ2 | `cashbook.payment.create` |
| POST | `/api/v1/cashbook/debt-payments/preview` `{ partnerType, partnerId, amount }` | xem trước phân bổ cũ nhất trước | `partners.*.debt.pay` |
| — | `/api/v1/cashbook/payment-discounts` | mẫu lệnh chứng từ (CKTT) | `partners.*.debt.adjust` |
| — | `/api/v1/cashbook/debt-adjustments` | mẫu lệnh chứng từ (DCN) | `partners.*.debt.adjust` |
| GET/POST/PUT | `/api/v1/cashbook/voucher-types` | loại thu/chi | `cashbook.fund.manage` |

DTO:
```ts
// S08: method tùy chọn (mặc định theo loại quỹ); txnTime chưa nhận (giờ = lúc ghi sổ; lùi giờ theo QĐ-02 mở ở lát 3);
//      id chứng từ = Idempotency-Key. Thanh toán công nợ: allocationMode ≠ NONE + đối tượng KH/NCC (+ quyền partners.*.debt.pay).
CashDocInput { docType: 'PT'|'PC'; fundId; voucherTypeId; method?; amount: Money;
               partnerType?: 'CUSTOMER'|'SUPPLIER'|'USER'|'DELIVERY'|'OTHER'; partnerId?; payerPayeeName?;
               businessResult: boolean; note?;
               allocationMode: 'NONE'|'AUTO_OLDEST'|'MANUAL'; allocations?: { docType; docId; amount: Money }[] }
CashVoucherView { id; code; direction; fundId; branchId; voucherTypeId; voucherTypeName; method; amount: Money; txnTime;
                  partnerType?; partnerId?; payerPayeeName?; businessResult; status; sourceDoc: { type; id; code };
                  reversesVoucherId?; isReversal; createdBy; note? }
CashSummaryDto  { from; to; opening; totalIn; totalOut; closing }        // Money dạng chuỗi
// CKTT: { partnerType, partnerId, amount, allocationMode?=AUTO_OLDEST, allocations?, note? }
// DCN:  { partnerType, partnerId, newDebt (âm được), note? } → delta = newDebt − (nợ − khoản có chưa phân bổ); delta 0 → VALIDATION_FAILED
// Hủy: POST /cash-docs/:id/cancel · /payment-discounts/:id/cancel · /debt-adjustments/:id/cancel { reason }
```

---

## 5. `purchasing` — Lát 1 (S09) · trả hàng nhập Lát 2 (S13)

| Method | Đường dẫn | Mô tả | Quyền | Lát |
|---|---|---|---|---|
| — | `/api/v1/purchasing/purchase-receipts` | **mẫu lệnh chứng từ**; `replace` = Mở phiếu (giữ mã, tăng phiên bản) | `purchasing.receipt.view/create/update/cancel` | 1 |
| POST | `/purchase-receipts/preview` | tính tổng, phân bổ giảm giá/chi phí, giá vốn dự kiến (không ghi) | `purchasing.receipt.create` | 1 |
| GET | `/purchase-receipts/:id/versions` | lịch sử phiên bản | `purchasing.receipt.view` | 1 |
| POST | `/purchase-receipts/:id/update-sale-prices` `[{ productId, priceBookId?, price }]` | cập nhật giá bán từ phiếu nhập | `catalog.price_book.update` | 1 |
| POST | `/purchase-receipts/import-lines` (multipart) | đọc Excel thành dòng | `purchasing.receipt.create` | 1 |
| GET | `/purchase-receipts/product-hints?ids=` (≤ 50) | tồn ở chi nhánh + đơn giá nhập gần nhất từng hàng (vòng 6 — CR-026) | `purchasing.receipt.view` | 1 |
| GET | `/purchase-receipts?…&createdBy&receivedBy&supplierInvoiceNo` | lọc thêm (vòng 6); trang đầu có `total` + `sums`; thân tạo / sửa / `PATCH …/info` nhận `supplierInvoiceNo` | `purchasing.receipt.view` | 1 |
| GET/POST/PUT/DELETE | `/api/v1/purchasing/cost-types`, `/:id` | chi phí nhập; GET mặc định = loại đang dùng áp được ở chi nhánh, `?all=true` (quyền quản lý) = tất cả; DELETE chỉ khi chưa dùng (`ENTITY_IN_USE`) | `purchasing.receipt.view` / `purchasing.cost_type.manage` | 1 |
| POST | `/api/v1/purchasing/purchase-returns` `{ purchaseReceiptId? (trống = trả nhanh), supplierId?, warehouseId?, lines[{ purchaseReceiptLineId? / productId, qty, returnPrice? }], refundableCosts?, supplierPaid? { amount, fundId, method? } }` · `/preview` · GET danh sách, `/:id` · POST `/:id/cancel` · `GET /purchase-receipts/:id/returnable` | THN: giá trả mặc định = giá nhập sau giảm giá dòng (theo phiếu) / giá vốn (trả nhanh); chi phí hoàn gợi ý theo tỷ lệ; vượt tồn → `SUPPLIER_RETURN_EXCEEDS_STOCK`; vượt SL phiếu → `RETURN_EXCEEDS_SOLD` | `purchasing.return.*` | 2 |

DTO:
```ts
// S09 (CR-006): danh sách `?from&to` (ngày YYYY-MM-DD) `&status=DRAFT,COMPLETED` `&q` (mã phiếu, NCC, mã/tên hàng) `&supplierId&cursor&limit`;
//   id phiếu = Idempotency-Key của lệnh tạo; phiếu tạm có mã ngay; "hoàn thành" giữ id + mã; PUT phiếu tạm chưa dùng If-Match;
//   hủy `{ reason, cancelLinkedVouchers = true }` (false: tiền đã trả thành khoản NCC còn nợ lại mình); `txnTime` chưa nhận (QĐ-02 — lát 3);
//   chi phí "bên khác" vào giá vốn nhưng không vào nợ NCC, chưa tự lập phiếu chi (trả bằng phiếu chi tay ở Sổ quỹ);
//   in = mẫu tạm ở giao diện (mẫu chuẩn S16); xuất Excel danh sách = nút "Xuất" của bảng (chưa có `/export` chi tiết).
PurchaseReceiptInput { action: 'draft'|'complete'; warehouseId; supplierId?; note?; receivedBy?;
                       lines: (LineInput & { unitPrice: UnitPrice })[];
                       discount?: Money; discountRatio?: Ratio;
                       costs?: { costTypeId; value?: Money; valueRatio?: Ratio }[];
                       payment?: { amount: Money; fundId; method } }
PurchaseReceiptView  { id; code; versionNo; status; txnTime; warehouseId; supplier?: { id; code; name };
                       totals: { totalGoods; discount; supplierCosts; otherCosts; totalPayable; paid; debt: Money };
                       lines: (LineView & { allocatedDiscount; allocatedCost: Money; stockValue: Value4; unitCostIn: UnitCost })[];
                       payments: CashVoucherView[] }
PurchaseReturnInput  { action; warehouseId; purchaseReceiptId?; supplierId?;
                       lines: { productId; qty: Qty; returnPrice: UnitPrice; purchaseReceiptLineId? }[];
                       refundableCosts?: Money; supplierPaid?: { amount: Money; fundId; method } }
```

---

## 6. `inventory` — Lát 2 (S14, S15); cảnh báo âm kho Lát 3

| Method | Đường dẫn | Mô tả | Quyền |
|---|---|---|---|
| GET | `/api/v1/inventory/stock?q&categoryId&warehouseId&stock=in\|out\|below_min\|above_max&cursor` | S14: tồn chi nhánh đang làm việc / 1 kho, khách đặt, khả dụng, định mức, toàn chuỗi (các CN được xem), giá vốn + giá trị (nếu quyền) | `catalog.product.view` |
| GET | `/api/v1/inventory/stock/:productId` | S14: tồn theo chi nhánh → kho, giá vốn CN (nếu quyền) | `catalog.product.view` |
| GET | `/api/v1/inventory/stock-card?productId&warehouseId&from&to&docTypes=HD,PN…&reversals=only\|exclude&cursor` | S14: thẻ kho đầy đủ (tên đối tác, kho) | `catalog.product.view` |
| GET | `/api/v1/inventory/branch-users` | S14: người dùng chi nhánh (chọn người xuất / người nhận) | `catalog.product.view` |
| GET / POST | `/api/v1/inventory/stocktakes` · `{ action: 'draft'\|'complete', warehouseId, isOpening?, note?, lines?: [{ productId, actualQty?, openingUnitCost? }] }` | danh sách · tạo phiếu tạm (có mã ngay) / tạo và cân bằng luôn | `.view` · `.create` (+`.complete`; đầu kỳ + `cost.view`) |
| GET | `/stocktakes/:id` | chi tiết; phiếu tạm: tồn hiện tại + giá trị lệch ước tính | `inventory.stocktake.view` |
| PUT | `/stocktakes/:id/lines` `[{ productId, actualQty?: string\|null, mode?: 'OVERWRITE'\|'ADD'\|'MATCH', openingUnitCost? }]` | ghi số đếm (lưu tồn lúc đếm; ADD giữ tồn lúc đếm lần đầu; MATCH = số phần mềm; null = xóa số; hàng đơn vị quy đổi → đổi về cơ bản) | `inventory.stocktake.update` |
| DELETE | `/stocktakes/:id/lines/:productId` | bỏ dòng | `inventory.stocktake.update` |
| POST | `/stocktakes/:id/add-category` `{ categoryId }` | thêm cả nhóm hàng (kể cả nhóm con) | `inventory.stocktake.update` |
| POST | `/stocktakes/merge` `{ ids }` | gộp phiếu tạm cùng kho (cộng thực tế, tồn lúc đếm sớm nhất; phiếu cũ → Đã hủy "Đã gộp vào …") | `inventory.stocktake.merge` |
| GET | `/stocktakes/:id/interleaved` | dòng có chứng từ xen ngang (kèm chứng từ), số dòng trống, số hàng sẽ về 0 khi kiểm toàn bộ kho | `inventory.stocktake.view` |
| POST | `/stocktakes/:id/complete` `{ countAll?, blankLines?: 'ZERO'\|'DROP', recountLineIds? }` | cân bằng (còn dòng trống mà không chọn → `VALIDATION_FAILED` + `details.blankCount`) | `inventory.stocktake.complete` |
| POST | `/stocktakes/:id/cancel` `{ reason }` · `/stocktakes/:id/copy` · PATCH `/stocktakes/:id/info` `{ note }` | hủy (đảo số lệch tại lúc hủy) · sao chép · ghi chú | `.cancel` · `.create` · `.update` |
| GET / POST | `/api/v1/inventory/disposals` · `{ action, warehouseId, categoryId (lý do), handledBy?, relatedDocCode?, note?, lines: [{ productId, qty, note? }] }` | xuất hủy (XH): danh sách · tạo phiếu tạm / hoàn thành | `inventory.disposal.view` · `.create` |
| GET / PUT | `/disposals/:id` | chi tiết · sửa phiếu tạm | `.view` · `.create` |
| POST | `/disposals/:id/complete` · `/disposals/:id/cancel` `{ reason }` · `/disposals/:id/copy`; PATCH `/disposals/:id/info` `{ note?, handledBy? }` | | `.create` · `.cancel` · `.create` · `.update` |
| — | `/api/v1/inventory/internal-issues` (như disposals; `categoryId` = loại xuất, thêm `receiverUserId`; PATCH info đổi được loại xuất) | xuất dùng nội bộ (XD) | `inventory.internal_issue.*` |
| GET / POST / PUT | `/api/v1/inventory/disposal-reasons`, `/internal-issue-types` (`/:id`) `{ name }` | danh mục (tên trùng → `DUPLICATE_VALUE`) | `.view` (GET) · `.update` |
| GET / POST | `/api/v1/inventory/transfers?direction=out\|in\|all&from&to&status&q&discrepancy` · `{ action: 'draft'\|'send', fromWarehouseId, toWarehouseId, relatedDocCode?, note?, lines: [{ productId, qty, note? }] }` | S15: danh sách chiều đi / đến · tạo phiếu tạm / gửi luôn (Đang chuyển; giá chuyển = giá vốn CN chuyển, không nhập tay) | `inventory.transfer.view` · `.create` |
| GET / PUT | `/transfers/:id` | chi tiết (bên chuyển + bên nhận; phiếu tạm chỉ bên chuyển) · sửa phiếu tạm | `.view` · `.update` |
| POST | `/transfers/:id/complete` · `/transfers/:id/copy` | gửi phiếu tạm · sao chép | `.create` |
| POST | `/transfers/:id/receive` `{ note? }` | nhận đúng SL trên phiếu (QĐ-04), ghi sổ `CHN`; có báo lệch mở → `TRANSFER_HAS_DISCREPANCY` | `inventory.transfer.receive` (chi nhánh nhận) |
| POST | `/transfers/:id/cancel` `{ reason }` | bên chuyển; phiếu tạm / Đang chuyển (đảo tại lúc hủy, báo lệch tự đóng); Đã nhận → `DOC_STATUS_INVALID` | `inventory.transfer.cancel` |
| POST | `/transfers/:id/discrepancies` `{ note, images? }` | Báo lệch (chi nhánh nhận; ghi chú bắt buộc); thông báo bên chuyển + người có quyền xử lý 2 chi nhánh | `inventory.transfer.receive` |
| POST | `/transfers/:id/discrepancies/:did/resolve` `{ resolutionNote, relatedDocCode? }` | gỡ / đóng báo lệch | `inventory.transfer_discrepancy.resolve`, hoặc chi nhánh nhận có `.receive` |
| GET | `/api/v1/inventory/transfers/pending` | số phiếu Đang chuyển: chờ nhận, có báo lệch, quá 3 ngày | `inventory.transfer.view` |
| GET | `/api/v1/inventory/transfers/targets` | chi nhánh + kho nhận đang hoạt động (chọn khi lập phiếu) | `inventory.transfer.view` |
| GET | `/api/v1/inventory/negative-alerts?status&cursor&limit` → trang + `counts { NEW, RECOVERED, RESOLVED }` | Cảnh báo bán âm kho (S19): Mới → Đã bù tồn (sự kiện `stock.recovered`) → Đã xử lý; `onHandNow` = tồn hiện tại | `inventory.negative_alert.view` |
| POST | `/negative-alerts/:id/resolve` `{ note, relatedDocType?, relatedDocId? }` | | `inventory.negative_alert.resolve` |

---

## 7. `sales` — Lát 2 (S11–S13, S16)

| Method | Đường dẫn | Mô tả | Quyền |
|---|---|---|---|
| POST | `/api/v1/sales/invoices/quote` | tính giỏ hàng bằng domain-core (giá, bảng giá, giảm giá, thuế, thu khác, làm tròn tiền mặt khi có thanh toán tiền mặt) — POS gọi trước khi thanh toán; trả `warnings` (`OUTSIDE_PRICE_BOOK`) | `sales.invoice.create` |
| POST | `/api/v1/sales/invoices` `{ warehouseId?, customerId?, priceBookId?, soldBy?, saleChannelId?, lines[{ productId, qty, unitPrice?, lineDiscount?, lineDiscountRatio?, note? }], discount?, discountRatio?, surcharges[], payments[{ method, amount, fundId?, bankRef? }], overpayHandling?, collectOldDebt?, expectedTotal?, note?, saleTime? }` | lập + ghi sổ luôn (GĐ1 không có hóa đơn tạm); id = Idempotency-Key; `expectedTotal` lệch → `PRICE_CHANGED` kèm `details.quote`; tiền mặt dư → tiền thừa; chuyển khoản / thẻ dư → ghi có (khách lẻ → lỗi); trả thiếu khách lẻ → `WALKIN_DEBT_NOT_ALLOWED`; hạn mức nợ (`DEBT_LIMIT_EXCEEDED` / cảnh báo); sửa giá cần `sales.price.edit`, giảm quá `max_discount_ratio` cần `sales.discount.limit`, đổi người bán cần `sales.seller.change`; `saleTime` lệch > 60 giây cần `sales.invoice.change_time` (CR-018: ghi sổ rồi dời giờ như S18, không dời được → cảnh báo `SALE_TIME_NOT_CHANGED`) | `sales.invoice.create` |
| POST | `/invoices/:id/cancel` `{ reason, cancelLinkedVouchers? }` · `/invoices/:id/replace` (thân như tạo) → `HD….01` · `/invoices/:id/copy` → thân lệnh tạo | hủy / sửa ghi đảo tại lúc làm (QĐ-11 = B), quyền theo tuổi (`CANCEL_NOT_ALLOWED_AGE`), đã phát hành HĐĐT → `EINVOICE_ISSUED` | `sales.invoice.cancel` / `update` / `create` |
| PUT | `/invoices/:id/info` `{ soldBy?, saleChannelId?, note? }` (vòng 5 — CR-025) | sửa thông tin không ảnh hưởng sổ của hóa đơn hoàn thành; audit | `sales.invoice.update` (+ `sales.seller.change` khi đổi người bán) |
| GET | `/invoices?from&to&status&q&customerId&soldBy&method&source&cursor&limit` · `/invoices/:id` | thu ngân chỉ thấy của mình nếu thiếu `sales.other_staff.view`; chi tiết có dòng (+ giá vốn nếu có `cost.view`), thành phần combo, thu khác, thanh toán, phiếu thu, bản sửa / bị sửa | `sales.invoice.view` |
| GET | `/invoices/:id/returnable` | SL còn trả được từng dòng, tiền hoàn nếu trả hết, thu khác hoàn được, cảnh báo quá hạn | `sales.return.create` |
| POST | `/api/v1/sales/returns` `{ invoiceId? (trống = trả nhanh), warehouseId?, customerId? (trả nhanh), lines[{ invoiceLineId? / productId + unitPrice?, qty }], returnFee?, discount?, surcharges[], refunds[{ method, amount, fundId? }] (trống = hoàn đủ tiền mặt), exchange? { lines, discount?, payments?, expectedTotal? } }` | lập + ghi sổ; đổi hàng → phiếu trả + hóa đơn mới 1 giao dịch (`related`); chi nhánh khác → `BRANCH_SCOPE_DENIED`; vượt → `RETURN_EXCEEDS_SOLD`; quá hạn → cảnh báo / `RETURN_PERIOD_EXPIRED`; trả song song → `VERSION_CONFLICT` | `sales.return.create` (+ `sales.invoice.create` khi đổi; trả nhanh + `sales.return.without_invoice`, giá trả > giá bán + `sales.price.edit` — CR-047) |
| POST | `/api/v1/sales/returns/quote` | tính tiền hoàn (computeRefund) + hóa đơn đổi + `difference` | `sales.return.create` |
| GET | `/api/v1/sales/returns?from&to&status&q&invoiceId` · `/returns/:id` · POST `/returns/:id/cancel` | danh sách, chi tiết, hủy (QĐ-11 = B) | `sales.return.view` / `cancel` |
| GET/POST | `/api/v1/sales/shifts/current`, `POST /shifts/open` `{ openingCash, note }` | | `sales.invoice.create` |
| GET | `/shifts/:id/summary` | tổng theo phương thức, tiền mặt dự kiến (ca đã đóng → số đã chốt), `cancelledAfterClose`, `arrivedAfterClose` | ca của mình / `sales.shift.view_others` |
| POST | `/shifts/:id/close` `{ actualCash, cashCounts[], note, differenceReason? }` | đóng ca → phiếu KC bất biến | `sales.invoice.create` |
| GET | `/api/v1/sales/shifts?userId&from&to&status` | phiếu bàn giao ca | `sales.shift.view_others` cho người khác |
| POST | `/shifts/:id/confirm` | quản lý xác nhận chênh lệch (S16) | `sales.shift.view_others` |
| GET | `/api/v1/sales/sellers` | nhân viên chi nhánh — chọn người bán khác trên máy bán (S16) | `sales.invoice.create` |
| GET/POST/PUT | `/api/v1/sales/surcharge-types` (`?activeOnly`), `/sale-channels` | GET: mọi người đã đăng nhập (lọc theo chi nhánh đang làm) | `sales.settings.manage` (ghi) |

DTO:
```ts
SaleLineInput  extends LineInput { basePrice?: UnitPrice /* POS gửi để so */ }
InvoiceInput   { action: 'complete'; warehouseId; customerId?: Id | null; priceBookId?: Id | null; soldBy?: Id;
                 lines: SaleLineInput[]; discount?: Money; discountRatio?: Ratio;
                 surcharges?: { surchargeTypeId; amount: Money }[];
                 payments: { method; amount: Money; fundId? }[]; customerGiven?: Money;
                 overpayHandling?: 'CHANGE'|'CREDIT'; collectOldDebt?: Money; useCredit?: Money;
                 expectedTotal: Money /* số POS hiển thị — lệch → PRICE_CHANGED */; note? }
QuoteResult    { lines: { lineAmount; lineDiscount; allocatedDocDiscount; netAmount; preTaxAmount; vatAmount; grossAmount: Money;
                          netUnitPrice: UnitCost; basePrice: UnitPrice }[];
                 totalGoods; discount; preTaxTotal; vatTotal; grossTotal; surchargeTotal; total: Money; taxMode }
InvoiceView    { id; code; status; txnTime; customer?: { id; code; name } | null; warehouseId; soldBy; cashierId;
                 totals: QuoteResult; paid; debt; changeAmount: Money; payments: { method; amount; fundId? }[];
                 replaces?: { id; code }; replacedBy?: { id; code }; eInvoiceStatus; source }
ReturnInput    { action: 'complete'; type: 'BY_INVOICE'|'QUICK'|'EXCHANGE'; invoiceId?; warehouseId; customerId?;
                 lines: { invoiceLineId?; productId; qty: Qty; unitPrice?: UnitPrice }[];
                 returnFee?: Money; surchargeRefunds?: { surchargeTypeId; amount }[];
                 refund: { method; amount: Money; fundId? }[]; exchangeInvoice?: InvoiceInput }
```

---

### 7.x Khuyến mại + voucher (Gói 2 — CR-020)

| Route | Quyền | Ghi chú |
| --- | --- | --- |
| `GET/POST /api/v1/promotions`, `GET/PUT /api/v1/promotions/:id` | `marketing.promotion.view` / `.manage` | `rules` theo `kind`; không đổi `kind` |
| `GET/POST /api/v1/promotions/voucher-campaigns`, `GET/PUT …/:id` | `marketing.voucher.view` / `.manage` | đợt đã có mã dùng → không đổi mệnh giá |
| `GET/POST /api/v1/promotions/voucher-campaigns/:id/vouchers` | `marketing.voucher.view` / `.manage` | phát hành `{ count }` (≤ 1.000) hoặc `{ codes }` |
| `POST /api/v1/promotions/vouchers/:id/cancel` | `marketing.voucher.manage` | chỉ mã chưa dùng · 204 |
| `GET /api/v1/promotions/vouchers/check?code&branchId&total` | `sales.invoice.create` | máy bán kiểm mã trước khi thanh toán |

Hóa đơn (`quote`, tạo, sửa, đổi hàng): máy chủ bỏ hiệu lực khuyến mại gửi lên (dòng `promotionId` + giảm 100% → bỏ; giảm giá dòng / hóa đơn có
`promotionId` → xóa) rồi áp lại bằng `applyPromotions` (domain-core, cùng hàm máy bán). Giới hạn % giảm giá không áp cho phần khuyến mại.
`quote` trả thêm `lines[].promotionId`, `promotions[]`, `discountPromotionId`; chi tiết hóa đơn trả `promotionId`, `promotions[]`, `lines[].promotionId`.
Thanh toán `{ method: 'VOUCHER', amount: '0', voucherCode }`: trừ `min(mệnh giá, còn phải trả)`, không thối, không qua quỹ; hóa đơn offline không nhận voucher.

### 7.y Tích điểm / đổi điểm (Gói 3 — CR-021)

- Hóa đơn của khách có hồ sơ (thiết lập `loyalty_enabled`): `points_earned` = ⌊tiền khách trả cho hàng tích điểm × (1 − phần trả bằng điểm / voucher) ÷
  `loyalty_earn_amount`⌋, chia xuống dòng (`invoice_lines.points_earned`). Offline cũng tích.
- Thanh toán `{ method: 'POINTS', amount: '0', points }` (online, khách có hồ sơ, `loyalty_redeem_enabled`): tiền = điểm × `loyalty_point_value`,
  không qua quỹ; thiếu điểm (kiểm sau khi khóa) → `POINTS_NOT_ENOUGH` 422.
- Trả hàng trừ lại điểm của dòng theo tỉ lệ (lần trả cuối trừ hết phần còn lại); hủy / sửa hóa đơn đảo sổ điểm.
- `GET /api/v1/partners/customers/:id/points` (`partners.customer.view`): lịch sử điểm. Chi tiết hóa đơn trả `pointsEarned`, `pointsUsed`, `lines[].pointsEarned`.

### Combo (Gói 4 — CR-022)

- `POST/PUT /api/v1/catalog/products` nhận `components: [{ productId, quantity }]` khi `type = 'COMBO'` (1–50 dòng, không trùng, không chứa chính nó,
  không chứa combo khác; hàng không phải combo gửi `components` → `VALIDATION_FAILED`). Đổi loại hàng combo ↔ thường bị chặn.
- `GET /products`, `/products/:id` trả `components[{ productId, code, name, unitName, quantity, basePrice }]`; combo: tồn = số combo ráp được (làm tròn xuống, không âm),
  giá vốn = Σ giá vốn thành phần × SL.
- `DELETE /products/:id` chặn khi hàng đang là thành phần của combo chưa xóa.

### Đặt hàng khách (Gói 5 — CR-023, QĐ-06)

| Phương thức | Đường dẫn | Việc | Quyền |
|---|---|---|---|
| GET | `/api/v1/sales/orders?status=ACTIVE\|OPEN\|DELIVERING\|COMPLETED\|CANCELLED&q&customerId&from&to` | danh sách (`state` DELIVERING = đã giao một phần) | `sales.order.view` |
| GET | `/api/v1/sales/orders/:id` | chi tiết: dòng + SL đã giao, hóa đơn đã lập (+ cọc đã trừ) | `sales.order.view` |
| POST | `/api/v1/sales/orders` (Idempotency-Key = id) | lập phiếu đặt; `deposit { method, amount, fundId? }` → phiếu thu cọc (khách có hồ sơ, ≤ tổng) | `sales.order.create` |
| PUT | `/api/v1/sales/orders/:id` | sửa dòng / thông tin giao khi chưa giao, chưa trừ cọc (không đổi khách, cọc) | `sales.order.update` |
| POST | `/api/v1/sales/orders/:id/cancel` `{ reason }` | hủy khi chưa giao → đảo phiếu thu cọc tại ngày hủy (trả cọc) | `sales.order.cancel` |
| POST | `/api/v1/sales/orders/:id/finish` | kết thúc phiếu đang giao dở (cọc phải trừ hết) | `sales.order.update` |

- `POST /sales/invoices` (+ `/replace`, `/quote`) nhận `orderId`: cùng khách với phiếu đặt; thanh toán `DEPOSIT` (không qua quỹ) = min(cọc còn lại, cần trả),
  hóa đơn giao nốt phiếu đặt dùng hết cọc (thừa → ghi có cho khách); cộng SL đã giao; giao đủ + hết cọc → phiếu đặt `COMPLETED`.
  Hủy / sửa hóa đơn trả lại cọc + SL cho phiếu đặt (mở lại). Phiếu đặt đã kết thúc / hủy, hoặc giao vượt SL còn lại của 1 hàng
  trong phiếu đặt (CR-045) → `DOC_STATUS_INVALID`; hàng ngoài phiếu đặt vẫn bán kèm được.

## 8. `sync` — Lát 2 (danh mục) · Lát 3 (hóa đơn offline) (S11, S19)

| Method | Đường dẫn | Mô tả | Quyền |
|---|---|---|---|
| POST | `/api/v1/sync/sessions` `{ deviceId?, fromTxid? }` → `{ sessionId, deviceId, branchId, lowerTxid, upperTxid, entities[], deviceCode, lastDeviceSeq }` (S19: máy đánh số HDO tiếp từ `lastDeviceSeq`) | chốt mốc trên = `pg_snapshot_xmin(pg_current_snapshot())` 1 lần; `fromTxid` trống = tải toàn bộ | — (phiên đăng nhập kèm máy bán) |
| GET | `/api/v1/sync/sessions/:id/changes?entity&cursor&limit≤1000` → `{ entity, keyColumns, items, tombstones, nextCursor }` | `entity` = 1 bảng trong `SYNC_TABLES`; dòng `lowerTxid ≤ txid < upperTxid` theo (`txid`, khóa chính) tăng dần, lọc theo chi nhánh của máy (kho, khách, chỉ số khách, tồn, thiết lập chi nhánh, quyền…; bảng giá + dòng giá gửi cả chuỗi, máy tự lọc phạm vi); `tombstones` (khóa dòng bị xóa cứng) chỉ ở trang đầu — áp trước `items`; số giữ dạng chuỗi | — |
| POST | `/api/v1/sync/sessions/:id/finish` → `{ upperTxid }` | gọi khi đã tải hết mọi bảng → lưu mốc mới (`device_sync_cursors`) | — |
| POST | `/api/v1/sync/offline-invoices` `{ items: OfflineInvoice[] ≤ 50 }` (theo `deviceSeq` tăng dần; HTTP 200) → `[{ clientUuid, status: 'ACCEPTED'|'DUPLICATE'|'ERROR', invoiceId?, code, txnTime?, clockSuspect?, warnings[], error? }]` | S19: kiểm **từng** hóa đơn — hỏng → `ERROR` + "Hóa đơn offline lỗi", hóa đơn sau vẫn nhận; lỗi hệ thống → 5xx (máy gửi lại cả lô); chỉ phiên gắn máy bán | `sales.invoice.create` |
| GET | `/api/v1/sync/offline-issues?kind&status&cursor&limit` · `POST /offline-issues/:id/resolve { note }` | `kind` = `ERROR` (lỗi) · `REVIEW` (cần xem) · `CLOCK_SUSPECT` (nghi sai giờ máy) · `CUSTOMER_MERGED` (gộp khách tạm) | `sync.offline_issue.manage` |

```ts
OfflineInvoice { clientUuid; deviceSeq: number; code: string /* HDO-M017-000045 — phải đúng mã máy */; deviceSoldAt: Time;
                 clockOffsetMs: number | null /* giờ máy chủ − giờ máy lần đo gần nhất */; clockSampledAt: Time | null /* giờ máy lúc đo */;
                 monotonicElapsedMs: number | null /* đồng hồ đơn điệu từ lúc đo; null = trang đã tải lại */; catalogTxid: string | null;
                 cashierId?: Id /* thu ngân lúc bán; trống = người gửi */; tempCustomer?: { clientUuid; name; phone };
                 invoice: InvoiceInput & { taxMode; cashRounding: 'NONE'|'HUNDRED'|'THOUSAND';
                   computed: { payable; total; preTaxTotal; vatTotal } /* số máy đã thu — máy chủ giữ nguyên */;
                   lines: (SaleLineInput & { unitPrice: Money /* bắt buộc */; basePrice: Money /* giá bảng giá lúc bán */; vatRate })[];
                   surcharges: { surchargeTypeId; amount /* bắt buộc */ }[] } }
```

Giờ bán (12 §6.3): `deviceSoldAt + clockOffsetMs`. **Nghi sai giờ máy** (dùng giờ nhận + cờ `clock_suspect` + dòng `CLOCK_SUSPECT`) khi: chưa đo độ lệch,
|độ lệch| > 15 phút, đồng hồ máy bị chỉnh (giờ máy trôi khác đồng hồ đơn điệu > 5 phút), giờ ở tương lai, hoặc sớm hơn hóa đơn offline trước của cùng máy.
Ngày bán đã khóa sổ → ghi vào lúc nhận + "cần xem" `PERIOD_LOCKED`. Khách tạm: id đã có → dùng; trùng SĐT trong chi nhánh → gộp (`CUSTOMER_MERGED`);
còn lại tạo khách mới id = `tempCustomer.clientUuid`. Ghi nợ offline được; vượt hạn mức → "cần xem" (không chặn).

---

## 9. `reports` — Lát 2 (S17)

| Method | Đường dẫn | Quyền |
|---|---|---|
| GET | `/api/v1/reports/dashboard?branchIds&date&from&to` | `report.dashboard.view` |
| GET | `/api/v1/reports/end-of-day?date&branchId&userId&view=summary|sales|products|cash` | `report.end_of_day.view` |
| GET | `/api/v1/reports/cancelled-docs?from&to&branchId&docType&cursor&limit` | `report.cancelled.view` |
| GET | `/api/v1/reports/sales?from&to&branchIds&groupBy=day|branch|product|staff|channel` | `report.sales.view` (Gói 6 — CR-024: `staff` = nhân viên bán; phiếu trả trừ vào người bán hóa đơn gốc (không có hóa đơn gốc → người nhận trả), cùng quy tắc với bảng lương — 04/12, `channel` = kênh bán — đọc chứng từ, cùng quy tắc hủy) |
| GET | `/api/v1/reports/profit?from&to&branchIds&groupBy` (mặc định `product`) | `report.profit.view` (S17 thêm — cùng số liệu `sales`) |
| GET | `/api/v1/reports/stock-movement?from&to&branchIds&q&categoryId` (xuất nhập tồn theo hàng: tồn đầu, nhập, xuất, tồn cuối, `byType` theo loại chứng từ; giá trị khi `showCost`) | `report.inventory.view` (Gói 6 — CR-024, đọc `stock_movements`) |

Quy tắc chung (S17):

- **Phạm vi chi nhánh**: `branchIds` / `branchId` trống = chi nhánh đang làm việc (`X-Branch-Id`); `all` = mọi chi nhánh người dùng là
  thành viên **và** có quyền báo cáo đó (chủ cửa hàng: mọi chi nhánh); danh sách id cách dấu phẩy → chi nhánh không thuộc về
  `BRANCH_SCOPE_DENIED`, thuộc về nhưng thiếu quyền → `PERMISSION_DENIED`.
- **Giá vốn / lợi nhuận gộp** (`cogs`, `grossProfit`) chỉ có trong kết quả khi người xem có `cost.view` ở **mọi** chi nhánh trong phạm vi
  (`showCost`). Không có quyền → không có trường (không trả 0).
- **Số liệu lấy từ bảng tổng hợp ngày** (`daily_branch_metrics`, `daily_product_stats`, `posted_doc_metrics`). Hủy ghi âm vào **ngày hủy**,
  ngày gốc giữ nguyên (QĐ-11 = B). Doanh thu = trước thuế; doanh thu thuần = doanh thu − giá trị trả hàng; giá vốn = giá vốn bán − giá vốn
  hàng trả.
- `dashboard` → `{ date, branchIds, showCost, costRecalculating (S18), today, yesterday, month: PeriodSummary, hourly[24] { hour, revenue, netRevenue, invoiceCount },
  daily[] { date, netRevenue } (từ đầu tháng), topProducts (10 hàng doanh thu thuần cao nhất tháng), alerts { transferDiscrepancies (phiếu
  chuyển "Báo lệch" chưa xử lý), overLimitCustomers (nợ > hạn mức) } }`. `PeriodSummary = { revenue, returnValue, netRevenue, invoiceCount,
  returnCount, cancelledCount, discount, surcharge, cogs?, grossProfit? }`.
- `end-of-day` (1 ngày, 1 chi nhánh): `summary` → `{ sales: PeriodSummary + debtIncrease, payments[] (thu bán hàng theo phương thức),
  cash { in[], out[], totalIn, totalOut, net } (sổ quỹ, phiếu đảo ghi âm), products { productCount, qtySold, qtyReturned } }`;
  `sales` → mỗi sự kiện chứng từ trong ngày 1 dòng `{ docType, code, kind: POSTED | CANCEL, at, userName, customerName, revenue,
  returnValue, netRevenue, total }` + `totals` (Σ dòng = `summary`); `products` → theo hàng (SL bán / trả, doanh thu thuần, giá vốn?);
  `cash` → phiếu thu / chi trong ngày + `totals`. `userId` lọc `sales` / `cash` theo người lập.
- `cancelled-docs` (phân trang con trỏ, mới hủy trước): `{ docType, code, branchName, originalDate, cancelledAt, cancelDate,
  cancelledByName, createdByName, reason, replacedByCode (sửa = hủy + lập mới), value }`.
- `sales`: khoảng ngày ≤ 1 năm (mặc định đầu tháng → hôm nay), `{ from, to, groupBy, showCost, items[] { key, label, invoiceCount,
  returnCount, revenue, returnValue, netRevenue, cogs?, grossProfit? } }`; `groupBy=product` thêm `unitName`, `qty` (SL thuần), tối đa 2000 dòng.

---

## 10. Hệ thống

| Method | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/health` | sống / CSDL / Redis |
| GET | `/api/docs`, `/api/openapi.json` | OpenAPI (sinh `packages/api-client`) |
| GET | `/api/v1/admin/invariants/last-run` → `{ run: InvariantRun \| null }` | kết quả lần kiểm bất biến gần nhất (Chủ cửa hàng — S18) |
| POST | `/api/v1/admin/invariants/run` `{ full? }` → 202 `{ run }` (RUNNING) | Chủ cửa hàng bấm kiểm (chạy nền; mặc định mẫu 200 cặp hàng × chi nhánh cho bất biến 9; đang chạy dở → trả lần đó) |
| POST | `/api/v1/admin/code-counters/sync` → `{ counters }` | đẩy bộ đếm mã SP / CB / KH / NCC lên mã số lớn nhất đang có, không lùi (Chủ cửa hàng — CR-044; công cụ chuyển dữ liệu gọi sau khi nhập) |
| POST | `/api/v1/platform/txn-time/preview` `{ docType, docId, newTime, reason? }` → `TimeChangeInfo` | xem trước đổi thời gian (không ghi) — `platform.txn_time.change` (S18) |
| POST | `/api/v1/platform/txn-time/change` (+ `Idempotency-Key`) cùng thân → `TimeChangeInfo` | đổi thời gian giao dịch (QĐ-02) — `platform.txn_time.change` (S18) |

S18 — đổi thời gian giao dịch (CR-014):

- `docType` ∈ `PN, THN, HD, TH, XH, XD` (chủ dự án chốt: không đổi giờ chuyển hàng, kiểm kho); chứng từ phải đang có hiệu lực; `newTime` ISO, không
  ở tương lai, khác giờ cũ (`VALIDATION_FAILED`).
- Chặn: `PERIOD_LOCKED` (ngày cũ hoặc ngày mới đã khóa sổ), `TIME_CHANGE_NEGATIVE_STOCK` (dời làm tồn âm ở một thời điểm nào đó mà trước đó không âm),
  `RECALC_CHAIN_LOCKED` (hàng đã chuyển sang chi nhánh khác đã khóa sổ ở thời điểm nhận).
- `TimeChangeInfo = { docType, docId, code, oldTime, newTime, rows, background, changedDocs[] { docType, docId, code }, propagatedBranches[] }`:
  `rows` = số dòng sổ kho cần tính lại (mọi chi nhánh trong chuỗi); `rows ≤ 500` → tính lại ngay (`background = false`, `changedDocs` = chứng từ đổi giá vốn);
  nhiều hơn → chạy nền (`background = true`; báo cáo hiện `costRecalculating`).
- Báo cáo `dashboard`, `end-of-day?view=summary`, `sales`, `profit` thêm `costRecalculating: boolean` (còn yêu cầu tính lại ở chi nhánh trong phạm vi).

---

## 11. Danh sách khóa quyền GĐ1 (khai ở `contracts/permissions.ts`)

- Gói 2 (CR-020): `marketing.promotion.view|manage`, `marketing.voucher.view|manage` (migration 0012 gán cho vai trò mẫu Quản trị + Quản lý chi nhánh).

`platform.user.{view,create,update,delete,permission}` · `platform.role.{view,create,update,delete}` · `platform.branch.{view,create,update}` · `platform.warehouse.{view,create,update,delete}` · `platform.device.manage` · `platform.settings.update` · `platform.audit.view` · `platform.print_template.manage` · `platform.period_lock.manage` (owner) · `platform.txn_time.change` (owner — QĐ-02) · `platform.doc_cancel.{within_7_days,any_age}` (CR-002)
`catalog.category.{view,create,update,delete}` · `catalog.product.{view,create,update,delete,import,export,print_label}` · `catalog.price_book.{view,create,update,delete,import,export}` · `cost.view` · `purchasing.price.view`
`partners.supplier.{view,create,update,delete,import,export}` · `partners.supplier.debt.{view,pay,adjust}` · `partners.customer.{view,create,update,delete,import,export}` · `partners.customer.debt.{view,pay,adjust}` · `partners.customer_group.{view,create,update,delete}` · `partners.other_branch.view`
`cashbook.fund.{view,manage}` · `cashbook.receipt.create` · `cashbook.payment.create` · `cashbook.voucher.{update,cancel,export}`
`purchasing.receipt.{view,create,update,cancel,export}` · `purchasing.return.{view,create,update,cancel}` · `purchasing.cost_type.{view,manage}`
`inventory.stocktake.{view,create,update,complete,cancel,merge}` · `inventory.disposal.{view,create,update,cancel}` · `inventory.internal_issue.{view,create,update,cancel}` · `inventory.transfer.{view,create,update,receive,cancel}` · `inventory.transfer_discrepancy.resolve` · `inventory.negative_alert.{view,resolve}`
`sales.invoice.{view,create,update,cancel,reprint,export}` · `sales.return.{view,create,update,cancel}` · `sales.price.edit` · `sales.discount.limit` (giá trị %) · `sales.price_book.change` · `sales.seller.change` · `sales.other_staff.view` · `sales.shift.view_others` · `sales.settings.manage`
`sync.offline_issue.manage` · `report.{dashboard,end_of_day,cancelled,sales,inventory,debt,profit}.view`

- Quyền hủy theo tuổi chứng từ: `*.cancel` (được hủy loại chứng từ đó) + `CancelPolicyProvider` xét tuổi theo 2 khóa (CR-002): `platform.doc_cancel.any_age` (quản trị: không giới hạn) · `platform.doc_cancel.within_7_days` (quản lý: 7 ngày) · không có khóa nào = chỉ chứng từ của mình trong ca đang mở (thu ngân).
- Không có khóa "bán âm kho", "ghi nợ khách lẻ" (quy tắc cố định).

---

## 12. Tự kiểm
- Mọi module trong hợp đồng mục 2 có endpoint: platform, catalog, partners, cashbook, purchasing, sales, inventory, sync, reports ✔.
- Mọi chứng từ GĐ1 (HD, HDO, TH, PN, THN, CH, KK, XH, XD, PT, PC, CKTT, DCN, KC) có đường tạo / hủy; KC qua `shifts/:id/close` (không hủy) ✔.
- Mọi endpoint có quyền hoặc ghi rõ "—" ✔. Tiền / SL / giá trong DTO đều là chuỗi ✔.
- Thanh toán công nợ = `cash-docs` + `allocationMode` (không có loại chứng từ riêng — hợp đồng mục 8) ✔.


### Vòng 5 (CR-025) — danh sách

- `GET /sales/invoices`: thêm `saleChannelId`, `createdBy`, `returned=yes|no`, `priceBookId`, `method=DEPOSIT`; dòng có `returnCodes`; trang đầu có
  `total` + `sums { totalGoods, discount, total, paid, debt }` (chỉ hóa đơn hoàn thành). Chi tiết thêm `saleChannelId`, `saleChannelName`, `orderId`, `returns[]`.
- `GET /catalog/products`: `sort=code|name|price|created` (tiền tố `-` giảm dần), `supplierId`, `createdFrom`, `createdTo`, `allowsSale`, `withTotal=true` → `total`.

### Vòng 7 (CR-027)

- `GET /catalog/products?withTotal=true`: trang đầu thêm `sums { onHand }` (Σ tồn hàng thường theo bộ lọc, đơn vị cơ bản). `shelfIds` theo chi nhánh đang làm.
- `GET /sales/invoices?branchIds=<id,…>|all`: nhiều chi nhánh, quyền xét từng chi nhánh; dòng có `branchId`, `branchName`.

### H10 (CR-028)

- `GET /partners/suppliers`: NCC thêm `totalPurchased`, `totalNet`, `createdAt`; trang đầu `total` + `sums { debt, totalPurchased, totalNet }`;
  lọc `debtFrom`, `debtTo`, `purchasedFrom`, `purchasedTo`; `sort=code|name|created`.
- `GET /sales/returns`: lọc `customerId`, `type`, `createdBy`, `receivedBy`; dòng thêm `returnFee`, `discount`, `payable`, `createdByName`, `receivedByName`.
- `GET /purchasing/purchase-returns`: lọc `createdBy`, `returnedBy`; dòng thêm `totalQty`, `itemCount`, `payable`, `createdByName`, `returnedByName`.

### H11 (CR-029)

- `GET /inventory/stock-hints?ids=`: tồn chi nhánh + `unitCost` (cần `cost.view`) theo đơn vị của hàng.
- `GET /inventory/stocktakes`: lọc `createdBy`; dòng `countedByName`. `GET /inventory/disposals|internal-issues`: lọc `createdBy`, `handledBy`; dòng `createdByName`.
- `GET /inventory/transfers`: lọc `createdBy`, `dateBy=sent|received`; dòng `receivedQty`, `itemCount`, `createdByName`, `sentByName`, `receivedByName`.
- `GET /sales/orders?status=a,b`: nhiều trạng thái (+ `OPEN_ONLY`); dòng `phone`, `invoiceCodes`, `waitDays`.
- `GET /catalog/price-books/:id/items`: dòng `onHand`, `lastPurchasePrice` (cần `cost.view`).

### Thuế & Kế toán (CR-037)

Mọi route dưới `/accounting`, theo chi nhánh đang làm (`x-branch-id`) hoặc `branchId`. Quyền: `accounting.tax.view|manage`, `accounting.einvoice.view|issue|config`.

- `GET|PUT /accounting/tax-profile` — người nộp thuế của chi nhánh (MST 10 hoặc 10-3 số). `GET|PUT /accounting/tax-groups` — ngành theo nhóm hàng.
- `GET /accounting/books/:book?from&to` — sổ `S1a`, `S2a`, `S2b`, `S2c`, `S2d`, `S2e` (Thông tư 152/2025); có `rows` + `sums`.
- `GET /accounting/tax-declarations/preview?form&year&quarter` — số liệu tờ khai chưa lưu. `GET|POST /accounting/tax-declarations`,
  `GET|DELETE /accounting/tax-declarations/:id` (chỉ xóa nháp), `POST …/:id/submit` (đánh dấu đã nộp). Lập lại kỳ đã nộp = tờ khai bổ sung.
- `GET /accounting/einvoice/providers` · `GET|POST /accounting/einvoice/accounts` · `PUT /accounting/einvoice/accounts/:id` (không trả `config`).
- `GET /accounting/einvoice/invoices?status&from&to&q` — hóa đơn bán + trạng thái HĐĐT. `GET /accounting/einvoice/documents/:id`.
- `POST /accounting/einvoice/issue` `{ invoiceIds, accountId?, buyer? }` → từng hóa đơn `ISSUED` / `PENDING` / `ERROR`.
  `POST /accounting/einvoice/documents/:id/retry` · `POST …/:id/void-sandbox` (chỉ kết nối thử nghiệm).
### NV1 — Nhân viên (CR-038)

Mọi route `X-Branch-Id` (chi nhánh đang làm). Danh sách nhân viên = làm việc ở chi nhánh; bảng lương = chi nhánh trả lương.

| Phương thức | Đường dẫn | Quyền |
|---|---|---|
| GET / POST | `/api/v1/hr/employees` (`q`, `status`) | `hr.employee.view` / `hr.employee.manage` |
| GET / PUT / DELETE | `/api/v1/hr/employees/:id` (xóa = ẩn; còn nợ lương → `ENTITY_IN_USE`) | như trên |
| GET | `/api/v1/hr/employees/:id/payslips` → `{ items, owed }` | `hr.paysheet.view` |
| GET / POST / PUT / DELETE | `/api/v1/hr/shifts[/:id]` (`all=true` gồm ca ngừng) | `hr.timekeeping.view` / `.manage` |
| GET / POST | `/api/v1/hr/schedules` (`from`, `to` ≤ 92 ngày; POST `employeeIds`, `shiftIds`, `from`, `to`, `weekdays`) | như trên |
| POST | `/api/v1/hr/schedules/remove` `{ ids }` | `hr.timekeeping.manage` |
| GET / PUT | `/api/v1/hr/attendances` (PUT = chấm 1 ô, tính muộn / sớm / làm thêm) | `hr.timekeeping.view` / `.manage` |
| POST / DELETE | `/api/v1/hr/attendances/bulk` · `/api/v1/hr/attendances/:id` | `hr.timekeeping.manage` |
| GET / POST / PUT / DELETE | `/api/v1/hr/commission-tables[/:id]` | `hr.commission.view` / `.manage` |
| GET / POST | `/api/v1/hr/paysheets[/:id]` (POST `periodStart`, `periodEnd`, `employeeIds?`) | `hr.paysheet.view` / `.manage` |
| POST | `/api/v1/hr/paysheets/:id/recalc` · `/lock` · `/cancel` | `hr.paysheet.manage` |
| PUT | `/api/v1/hr/payslips/:id` (`extraBonus`, `extraDeduction`, `note` — bảng tạm tính) | `hr.paysheet.manage` |
| POST | `/api/v1/hr/paysheets/:id/pay` `{ fundId, method?, note?, items: [{ payslipId, amount }] }` — **Idempotency-Key**; mỗi phiếu lương 1 phiếu chi (id = khóa con suy từ khóa) | `hr.paysheet.pay` + `cashbook.payment.create` |

