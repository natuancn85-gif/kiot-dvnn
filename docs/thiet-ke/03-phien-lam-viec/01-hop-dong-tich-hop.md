# Hợp đồng tích hợp giữa các phần mềm (module, gói)

- Ngày lập: 22/11/2026 · Trạng thái: **bản 3** (29/11/2026 — S01 chốt tên bảng ở mục 2). S02–S04 hiện thực hóa các giao diện ở đây. Sau S04, sửa hợp đồng chỉ qua **Yêu cầu thay đổi** (hướng dẫn chung mục 4.4).
- Ưu tiên: thua file quyết định và tài liệu 12; thắng đặc tả module.
- Mục đích: mọi phiên viết code theo cùng một "khuôn", để module viết ở phiên này cắm được vào module viết ở phiên khác.

---

## 1. Các gói và chiều phụ thuộc

Bổ sung 4 gói vào cây ở tài liệu 12 §9.1: `contracts`, `ui`, `api-client`, `test-kit` (S00 đã cập nhật lại §9.1).

```
packages/
  contracts/       enum & kiểu dùng chung: loại chứng từ, trạng thái, mã lỗi, khóa quyền, tên sự kiện, DTO dùng chung
  domain-core/     hàm thuần (tài liệu 12 §1, mục 3 dưới)          → phụ thuộc: contracts, decimal.js
  db-schema/       schema Drizzle, migration SQL, trigger, sequence  → phụ thuộc: drizzle
  posting-engine/  bộ ghi sổ + bộ tính lại giá vốn (mục 4 dưới)     → phụ thuộc: contracts, domain-core, db-schema
  api-client/      sinh tự động từ OpenAPI của apps/api              → phụ thuộc: contracts
  ui/              component React dùng chung web + POS               → phụ thuộc: contracts, domain-core
  test-kit/        hàm tạo dữ liệu test, bộ kiểm bất biến (chỉ dùng trong test)
apps/
  api/             NestJS — các module nghiệp vụ                      → contracts, domain-core, db-schema, posting-engine
  web/             màn hình quản lý                                   → contracts, domain-core, ui, api-client
  pos/             màn hình bán hàng PWA                              → contracts, domain-core, ui, api-client
```

Luật (dependency-cruiser kiểm trong CI):
- `domain-core` không import gì của Node, CSDL, mạng → chạy được trên trình duyệt (POS offline).
- `web`, `pos` **không** import `apps/api`, `posting-engine`, `db-schema`; chỉ gọi máy chủ qua `api-client`.
- Trong `apps/api`, module A chỉ import module B qua `modules/B/index.ts` (giao diện công khai). Không import file bên trong module khác.
- Chỉ `posting-engine` ghi các bảng sổ (mục 2). Module nghiệp vụ ghi bảng chứng từ của chính mình **thông qua** handler mà bộ ghi sổ gọi trong cùng giao dịch (mục 4).
- `packages/db-schema` tách 2 lối vào: `db-schema` (bảng của module) và `db-schema/ledger` (bảng ở dòng `posting-engine` mục 2). Chỉ `posting-engine` (và `test-kit`, `reports`) được import `db-schema/ledger`.

---

## 2. Module và bảng thuộc về ai

Tên module trong code (thư mục `apps/api/src/modules/<tên>`). Tên bảng **đã chốt ở S01** — chi tiết cột: `thiet-ke/04-csdl-api/01-csdl-gd1.md`.

| Module (code) | Đặc tả | Bảng sở hữu (chỉ module này ghi) |
|---|---|---|
| `platform` | 01 | branches (gồm `lock_date`), warehouses, users, roles, role_permissions, user_branch_roles, user_permission_overrides, user_access_windows, user_product_group_scopes, sessions, devices, settings, audit_logs, notifications, print_templates |
| `catalog` | 02 | categories, brands, shelves, products, product_barcodes, product_attributes, product_images, product_shelves, product_branch_status, product_formulas (combo — dùng ở GĐ2), price_books, price_book_scopes, price_book_items, price_history, user_device_prefs, product_lots (GĐ2), product_serials (trừ cột trạng thái — posting-engine) |
| `partners` | 05 D2, 06 | customers, customer_groups, customer_group_members, suppliers, supplier_groups |
| `cashbook` | 07 | cash_funds, cash_fund_branches, cash_voucher_types, **cash_docs** (phiếu thu/chi tay PT/PC — gồm thanh toán công nợ), cash_doc_allocations, **payment_discounts** (CKTT), **debt_adjustments** (DCN) |
| `purchasing` | 05 | purchase_receipts, purchase_receipt_lines, purchase_receipt_costs, purchase_receipt_versions, purchase_returns, purchase_return_lines, purchase_cost_types, purchase_cost_type_branches |
| `sales` | 04 | invoices, invoice_lines, invoice_line_components, invoice_surcharges, invoice_payments, sales_returns, sales_return_lines, sales_return_line_components, sales_return_surcharges, shifts, shift_totals, shift_cash_counts, sale_channels, surcharge_types |
| `inventory` | 03 | stocktakes, stocktake_lines, **disposals**, disposal_lines, disposal_reasons, internal_issues, internal_issue_lines, internal_issue_types, transfers, transfer_lines, transfer_discrepancies, negative_stock_alerts |
| `sync` | 12 §6 | sync_sessions, device_sync_cursors, offline_invoice_issues (danh sách "lỗi" và "cần xem") |
| `reports` | 10 | chỉ đọc; được tạo view / materialized view riêng (schema `reports`) |
| **`posting-engine`** (gói) | 12 | stock_movements, stock_balances, branch_costs, lot_balances, trạng thái product_serials, partner_ledger, debt_allocations, **open_debt_items**, customer_stats, supplier_stats, cash_vouchers (cả tự động lẫn tay), fund_daily, point_ledger, **daily_product_stats**, **daily_branch_metrics**, outbox_events, processed_client_events, cost_recalc_queue, sync_tombstones (qua trigger) |

- Đọc chéo: module B cần dữ liệu của A → gọi **hàm truy vấn công khai** của A (ví dụ `CatalogQuery.getProductsForDocument`). Báo cáo (`reports`) được đọc thẳng mọi bảng nhưng không ghi.
- **Cột dẫn xuất** (đánh dấu ⚙ trong `01-csdl-gd1.md`) trên bảng của module khác — ví dụ `invoice_lines.unit_cost`, `*_lines.qty_returned`, `invoice_lines.refunded_*`, `transfer_lines.transfer_price`, `invoice_payments.cash_voucher_id`, `debt_adjustments.delta` — chỉ bộ ghi sổ và bộ tính lại cập nhật, module sở hữu bảng không tự sửa.
- Phiếu thu/chi tay: `cash_docs` là chứng từ của `cashbook`; dòng tiền thật vào `cash_vouchers` do bộ ghi sổ ghi (cùng mã PT/PC).

---

## 3. Kiểu dữ liệu dùng chung và `domain-core`

### 3.1 Kiểu
- `Money` (tiền VNĐ, số nguyên đồng), `Qty` (SL, 4 số lẻ), `UnitPrice` (4 số lẻ), `UnitCost` (6 số lẻ), `Value4` (giá trị kho, 4 số lẻ): lớp bọc decimal.js trong `domain-core`. Đọc/ghi CSDL và JSON **dạng chuỗi** (`"125000"`, `"0.335"`). Cấm `number`.
- ID: UUID v7 (chuỗi). Mã chứng từ (`code`): chuỗi.
- Thời gian: `timestamptz`, lưu UTC; JSON dạng ISO-8601 có múi giờ. **Ngày kinh doanh** = ngày theo giờ Asia/Ho_Chi_Minh: hàm `businessDate(ts)` — mọi bảng tổng hợp ngày, báo cáo, kết ca dùng hàm này.

### 3.2 Chữ ký hàm công khai (S03 làm; tên có thể chỉnh nhẹ ở S03 nhưng phải ghi lại vào đây)
```ts
// Làm tròn & phân bổ (12 §1.2–1.3)
roundMoney(x: Decimal): Money                                  // nửa lên, 0 số lẻ
allocate(total: Money, weights: Decimal[]): Money[]            // dồn phần dư vào dòng cuối có trọng số > 0
computeLine(input: LineInput): LineAmounts                     // line_amount, net_amount, pre_tax, vat, gross, net_unit_price
splitTax(net: Money, vatRate: Decimal, mode: 'INCLUSIVE' | 'EXCLUSIVE' | 'NONE'): { preTax: Money; vat: Money; gross: Money }
computeRefund(origLine: LineAmounts, alreadyRefunded: RefundTotals, qtyReturn: Qty, isFinal: boolean): RefundAmounts

// Giá vốn (12 §1.4)
type StockState = { qty: Qty; value: Value4; lastCost: UnitCost }
type StockStepKind = 'OUT' | 'IN_PRICED' | 'IN_AT_CURRENT' | 'SUPPLIER_RETURN'
applyStockStep(state: StockState, step: { kind: StockStepKind; qty: Qty; value?: Value4 }): {
  next: StockState; unitCost: UnitCost; valueChange: Value4; costAdjustment: Value4 }   // không bao giờ ném lỗi
reversalStep(original: { kind: StockStepKind; qty: Qty; valueChange: Value4 }): { kind: StockStepKind; qty: Qty; value: Value4 }
  // đảo dòng xuất → IN_PRICED v = |valueChange|; đảo dòng nhập → SUPPLIER_RETURN v = valueChange
  // (CSDL có thêm step_kind 'SAME_BRANCH_MOVE' cho chuyển kho cùng chi nhánh — bộ ghi sổ xử lý, không gọi applyStockStep)

// Lô (12 §6.4, QĐ-10)
allocateLots(balances: LotBalance[], qty: Qty): { lotId: string | null; qty: Qty }[]   // "Chưa có lô" trước, rồi FEFO; thiếu → lotId null (được âm)

// Bảng giá (QĐ-07)
pickPriceBook(ctx: { lastUsedId?: string; manualId?: string; branchId; userId; customerGroupIds: string[]; at: Date }, books: PriceBookMeta[]): string

// Thời gian
businessDate(ts: Date): string   // 'YYYY-MM-DD' theo Asia/Ho_Chi_Minh
```
- Máy bán và máy chủ dùng **cùng** các hàm này → cùng giỏ hàng ra cùng số tiền đến từng đồng.

**Đã hiện thực ở S03 (`packages/domain-core`)** — chữ ký trên giữ nguyên; thêm:
- Kiểu & hàm tạo: `money`, `qty`, `unitPrice`, `unitCost`, `value4`, `ratio` (làm tròn đúng số lẻ), `toD`, `str` (ghi chuỗi), `sum`, `min`, `max`, `D` (Decimal riêng: nửa lên, 40 chữ số). `number` chỉ nhận số nguyên an toàn (số thực → lỗi).
- `lineAmountOf(qty, price)`; `computeLine(line, taxMode)` (đã biết `allocatedDocDiscount`); **`computeDocument(lines, { docDiscount | docDiscountRatio, taxMode })`** — tính cả chứng từ (thành tiền → giảm giá dòng → phân bổ giảm giá chứng từ → tách thuế từng dòng). `vatRate` tính theo % (8 = 8%).
- `computeRefund(orig, already, qtyReturn, isFinal)` trả thêm `points` (trừ điểm cùng quy tắc dồn số dư); không bao giờ hoàn quá phần còn lại.
- `allocate`: phần chênh âm (nhiều dòng cùng làm tròn lên) không đẩy dòng cuối xuống dưới 0 — lùi dần sang dòng có trọng số > 0 phía trước; không có trọng số > 0 → chia đều.
- `emptyStockState()`, `replaySteps(start, steps)` (bộ tính lại, bất biến 9).
- `isPriceBookApplicable(book, ctx)`; hằng **`GENERAL_PRICE_BOOK = 'GENERAL'`** là kết quả `pickPriceBook` khi dùng Bảng giá chung.
- `allocateLots` nhận `{ lotId, expiryDate?, onHand }[]`; lô không có HSD xếp cuối.

---

## 4. Bộ ghi sổ `posting-engine` (S04 làm)

### 4.1 Handler của từng loại chứng từ
Mỗi module nghiệp vụ viết 1 handler cho mỗi loại chứng từ nó sở hữu, theo giao diện:
```ts
interface DocumentHandler<TDoc> {
  readonly docType: DocType                                       // từ contracts (mục 8)
  validateStatic(doc: TDoc, ctx: HandlerCtx): void                // quyền, dữ liệu bắt buộc, trạng thái; lỗi → ném DomainError
  lockKeys(doc: TDoc): LockKeys                                   // tài nguyên cần khóa; bộ ghi sổ tự sắp thứ tự (12 §3.1)
  buildLedgerPlan(doc: TDoc, snap: Snapshot): LedgerPlan          // HÀM THUẦN, gọi applyStockStep trên snapshot đã khóa
  checkConstraints(doc: TDoc, plan: LedgerPlan, snap: Snapshot): Violation[]   // HÀM THUẦN
  saveDocument(tx: Tx, doc: TDoc, assigned: { id: string; code: string }): Promise<void>  // ghi bảng chứng từ của module, trong cùng giao dịch
  checkCancel?(saved: SavedDocRef, snap: Snapshot, ctx: HandlerCtx): Violation[]          // điều kiện hủy riêng (HĐĐT, tuổi chứng từ…)
}

type LockKeys = {
  stock: { branchId: string; warehouseId: string; productId: string }[]
  lots?: { warehouseId: string; productId: string }[]
  serials?: { warehouseId: string; serialIds: string[]; expectStatus: string; setStatus: string }[]
  partners?: { type: 'CUSTOMER' | 'SUPPLIER'; id: string }[]     // khách lẻ: không có
  cashLimitFunds?: { fundId: string; branchId: string }[]        // chỉ khi bật chặn chi vượt tồn quỹ tiền mặt
}

type LedgerPlan = {
  stock: { warehouseId; productId; qtyChange: Qty; kind: StockStepKind; value?: Value4; unitCost: UnitCost;
           valueChange: Value4; costAdjustment: Value4; lotId?: string | null; serialIds?: string[];
           docLineId: string; reversesMovementId?: string }[]
  partner: { type: 'CUSTOMER' | 'SUPPLIER' | 'DELIVERY'; partnerId: string; amountChange: Money; docLineId?: string }[]
  allocations: { creditDocType; creditDocId; debitDocType; debitDocId; amount: Money }[]
  cash: { fundId; direction: 'IN' | 'OUT'; amount: Money; method: PaymentMethod; partner?: PartnerRef; affectsPnl: boolean; note?: string }[]
  points: { customerId: string; pointsChange: Decimal; reason: string }[]
  metrics: { metric: DailyMetric; amount: Decimal; productId?: string }[]   // doanh thu, giảm giá, trả hàng… cho tổng hợp ngày
  outbox: OutboxEvent[]                                                     // mục 7
}
```
- Bộ ghi sổ **tự tính** phần tổng hợp ngày về kho và quỹ từ `stock` và `cash`; handler chỉ khai `metrics` riêng của nghiệp vụ (doanh thu, giảm giá…).
- `Snapshot` = số dư đã khóa: tồn theo kho, trạng thái giá vốn theo chi nhánh, số dư lô, số dư đối tác (nợ, điểm, hạn mức), thiết lập liên quan, `now`.

### 4.2 Các lệnh
```ts
post<T>(handler: DocumentHandler<T>, doc: T, meta: PostMeta): Promise<PostResult>
cancel(docType: DocType, docId: string, meta: CancelMeta): Promise<PostResult>       // QĐ-11 = B: bút toán đảo mang thời điểm hủy
replace<T>(handler: DocumentHandler<T>, oldDocId: string, newDoc: T, meta: PostMeta): Promise<PostResult>
     // sửa = hủy bản cũ + tạo bản mới trong CÙNG giao dịch, cả hai tại thời điểm sửa.
     // Mã: hóa đơn → mã cũ + .01, .02… (QĐ-08); phiếu nhập ("Mở phiếu") → giữ nguyên mã, lưu số phiên bản (12 §4.2).
     // Handler khai cách đặt mã qua thuộc tính replaceCodePolicy: 'SUFFIX' | 'KEEP_WITH_VERSION'.

type PostMeta = { clientUuid: string; actorId: string; branchId: string; deviceId?: string; deviceSeq?: number;
                  source: 'web' | 'pos' | 'offline' | 'api' | 'import'; txnTime?: Date /* chỉ hóa đơn offline */ }
type CancelMeta = { clientUuid: string; actorId: string; reason: string; cancelLinkedVouchers: boolean }
type PostResult = { docId: string; code: string; status: string; warnings: Warning[] }
```
- Cùng `clientUuid` gửi lại → trả `PostResult` cũ (`processed_client_events`), không tạo mới.
- Hủy: bộ ghi sổ tự dựng bút toán đảo **từ các dòng sổ đã lưu** của chứng từ (`reversalStep` cho từng dòng kho), không cần handler dựng lại. Handler chỉ góp `checkCancel`.
- Bộ ghi sổ tự kiểm: kỳ khóa sổ (qua `PeriodLockProvider` do `platform` cung cấp), quyền hủy theo tuổi chứng từ (qua `CancelPolicyProvider`), trạng thái HĐĐT (cột `e_invoice_status` trên chứng từ bán, mặc định `NONE` ở GĐ1).
- Thứ tự trong giao dịch: kiểm tĩnh → tạo dòng số dư thiếu → khóa theo 12 §3.1 → đọc snapshot → `buildLedgerPlan` → `checkConstraints` → `saveDocument` → ghi sổ, số dư, tổng hợp ngày, nhật ký, outbox → commit.

### 4.3 Hàm đọc công khai của bộ ghi sổ (module khác dùng, không đọc thẳng bảng sổ)
```ts
StockQuery.onHand({ warehouseId?, branchId?, productIds }): { productId; warehouseId; onHand: Qty; available: Qty }[]
StockQuery.stockCard({ productId, warehouseId?, branchId?, from, to, cursor }): StockMovementView[]   // thẻ kho
StockQuery.branchCost({ branchId, productIds }): { productId; avgCost: UnitCost; isRecalculating: boolean }[]
PartnerQuery.balance({ type, partnerId }): { debt: Money; unallocatedCredit: Money; points?: Decimal }
PartnerQuery.openDocuments({ type, partnerId }): { docType; docId; code; txnTime; remaining: Money }[]      // tuổi nợ, phân bổ (đọc open_debt_items)
CashQuery.fundBalance({ fundId, branchId?, at }): Money
```
`reports` là ngoại lệ duy nhất được đọc thẳng bảng sổ (để làm báo cáo nhanh).

### 4.4 Nhà cung cấp dịch vụ do module khác cài (bộ ghi sổ chỉ biết giao diện)
| Giao diện | Cài ở | Dùng cho |
|---|---|---|
| `PeriodLockProvider.assertOpen(branchId, txnTime)` | platform | khóa sổ |
| `CancelPolicyProvider.check(actor, docType, doc)` | platform | quyền hủy theo tuổi chứng từ |
| `CodeProvider.next(docType, branchId)` | platform | sinh mã từ SEQUENCE (12 §3.2) |
| `AuditSink.write(entry)` | platform | nhật ký thao tác |
| `FundResolver.cashFund(branchId)`, `.fundFor(method, accountId)` | cashbook | chọn quỹ cho phiếu thu/chi tự động |

---

## 5. Quy ước API HTTP (apps/api)

- Gốc: `/api/v1/<module>/<tài-nguyên>`; tên trong code và đường dẫn bằng tiếng Anh, chữ thường, gạch nối (`/api/v1/purchasing/purchase-receipts`). Chữ hiển thị trên giao diện bằng tiếng Việt. Danh sách endpoint GĐ1: `thiet-ke/04-csdl-api/02-api-gd1.md`.
- Header:
  - `Authorization: Bearer <token>`
  - `X-Branch-Id`: chi nhánh đang làm việc (bắt buộc với mọi API theo chi nhánh)
  - `Idempotency-Key`: = `client_uuid`, **bắt buộc** với lệnh tạo / hoàn thành / hủy / sửa chứng từ
  - `X-Device-Id`: máy bán (POS)
- Dữ liệu: tiền, SL, giá là **chuỗi**; thời gian ISO-8601; enum dùng mã trong `contracts`.
- Danh sách: `GET …?cursor=&limit=` (mặc định 50, tối đa 100) → `{ items, nextCursor }`; lọc bằng tham số rõ tên (`from`, `to`, `status`, `q`…).
- Lệnh chứng từ (cùng mẫu cho mọi loại):

| Lệnh | Đường dẫn |
|---|---|
| Tạo phiếu tạm | `POST /<docs>` với `"action": "draft"` |
| Tạo và hoàn thành | `POST /<docs>` với `"action": "complete"` |
| Sửa phiếu tạm | `PUT /<docs>/:id` (header `If-Match: <version>`) |
| Hoàn thành phiếu tạm | `POST /<docs>/:id/complete` |
| Hủy | `POST /<docs>/:id/cancel` `{ reason, cancelLinkedVouchers }` |
| Sửa chứng từ đã hoàn thành | `POST /<docs>/:id/replace` `{ …chứng từ mới }` |
| Sao chép | `POST /<docs>/:id/copy` → phiếu tạm mới |

- Lỗi: `{ "code": "STOCK_INSUFFICIENT", "message": "<tiếng Việt cho người dùng>", "details": { … } }`. HTTP: 400 dữ liệu sai · 401 chưa đăng nhập · 403 không có quyền · 404 · 409 xung đột phiên bản / đang xử lý cùng `Idempotency-Key` · 422 vi phạm nghiệp vụ.
- OpenAPI sinh từ NestJS; `packages/api-client` sinh tự động từ file này; CI so sánh OpenAPI với nhánh `main` và báo thay đổi phá vỡ (cần CR).

---

## 6. Mã lỗi chung (`contracts/errors.ts`)

| Mã | Khi nào |
|---|---|
| `VALIDATION_FAILED` | Dữ liệu thiếu/sai định dạng |
| `UNAUTHENTICATED`, `PERMISSION_DENIED`, `BRANCH_SCOPE_DENIED` | Đăng nhập, quyền, không thuộc chi nhánh |
| `NOT_FOUND`, `VERSION_CONFLICT`, `IDEMPOTENCY_IN_PROGRESS` | Không thấy; 2 người cùng sửa; lệnh trùng đang chạy |
| `IDEMPOTENCY_KEY_REUSED` | Cùng `Idempotency-Key` nhưng nội dung khác (so `request_hash`) |
| `DOC_STATUS_INVALID` | Thao tác không hợp với trạng thái chứng từ |
| `PERIOD_LOCKED` | Ngày chứng từ trước ngày khóa sổ |
| `CANCEL_NOT_ALLOWED_AGE` | Quá tuổi chứng từ so với quyền hủy |
| `EINVOICE_ISSUED`, `EINVOICE_PROCESSING` | Chứng từ đã/đang phát hành HĐĐT (12 §4.1) |
| `STOCK_INSUFFICIENT` | Tồn khả dụng không đủ (online), kể cả khi hủy chứng từ nhập |
| `SUPPLIER_RETURN_EXCEEDS_STOCK` | Trả NCC vượt tồn |
| `DEBT_LIMIT_EXCEEDED` | Vượt hạn mức nợ (chế độ chặn) |
| `WALKIN_DEBT_NOT_ALLOWED` | Khách lẻ còn nợ (QĐ-13) |
| `DUPLICATE_PHONE` | SĐT đã có trong chi nhánh (QĐ-09) |
| `SERIAL_UNAVAILABLE`, `LOT_REQUIRED` | Serial không ở trạng thái hợp lệ; hàng bắt buộc chọn lô |
| `PRICE_CHANGED` | Hóa đơn online: máy chủ tính ra số khác (12 §6.6) — kèm số mới |
| `TRANSFER_HAS_DISCREPANCY` | Phiếu chuyển đang có Báo lệch |
| `TIME_CHANGE_NEGATIVE_STOCK`, `RECALC_CHAIN_LOCKED` | Đổi thời gian làm âm tồn; chuỗi lan truyền chạm kỳ khóa (12 §5) |
| `OFFLINE_DOC_NOT_SYNCED` | Thao tác trên hóa đơn offline chưa đồng bộ |
| `CASH_OVERDRAFT` | Chi vượt tồn quỹ tiền mặt (khi bật thiết lập) |

Module được thêm mã mới (thay đổi "thêm vào", ghi CR).

---

## 7. Sự kiện outbox (`contracts/events.ts`)

Gửi **sau khi commit**; bên nhận phải chịu được nhận trùng.

| Sự kiện | Phát bởi | Nội dung chính | Bên nhận |
|---|---|---|---|
| `document.posted` | posting-engine | docType, docId, branchId, txnTime | reports (làm tươi), notifications |
| `document.cancelled` | posting-engine | docType, docId, reason, actorId | reports, notifications |
| `stock.negative_after_sync` | posting-engine | invoiceId, lineId, warehouseId, productId, onhandBefore/After | inventory (tạo Cảnh báo bán âm kho) |
| `stock.recovered` | posting-engine | warehouseId, productId | inventory (chuyển cảnh báo sang "Đã bù tồn") |
| `transfer.discrepancy_reported` | inventory | transferId, note | notifications |
| `customer.purchase_recorded` | posting-engine | customerId, amount | partners (nhóm khách tự cập nhật) |
| `notification.requested` | mọi module | userIds hoặc role + branchId, template, data | platform (thông báo) |
| `einvoice.issue_requested` | sales (GĐ2) | invoiceId | einvoice (GĐ2) |

---

## 8. Mã loại chứng từ, trạng thái, quyền

- `DocType` (contracts), theo tài liệu 00 §3: `HD`, `HDO` (hóa đơn offline), `TH` (trả hàng), `PN`, `THN`, `CH`, `KK`, `XH`, `XD`, `SX`, `PT`, `PC`, `CKTT` (chiết khấu thanh toán), `DCN`, `KC` (bàn giao ca), `DH`, `DHN`. Bảng tương ứng: `01-csdl-gd1.md` mục 12.
  - **Thanh toán công nợ** không phải loại riêng: là phiếu thu (khách trả nợ) / phiếu chi (trả nợ NCC) kèm các dòng phân bổ vào chứng từ còn nợ — như KiotViet.
  - Thêm loại mới bằng CR.
- Trạng thái chung: `DRAFT` (phiếu tạm) · `COMPLETED` (có hiệu lực; tên hiển thị theo từng loại) · `IN_TRANSIT` / `RECEIVED` (chuyển hàng) · `PROCESSING` (trả hàng / hóa đơn giao hàng đang xử lý) · `CANCELLED`. Không có trạng thái "đã xóa".
- **Khóa quyền**: `<module>.<tài-nguyên>.<hành-động>`, ví dụ `purchasing.receipt.create`, `sales.invoice.cancel`, `sales.price.edit`, `sales.discount.limit` (kèm giá trị %), `cost.view`, `report.profit.view`, `partners.other_branch.view`, `platform.txn_time.change` (chỉ quản trị — QĐ-02), `inventory.negative_alert.resolve`, `inventory.transfer_discrepancy.resolve`. Danh sách GĐ1: `02-api-gd1.md` mục 11.
  - Mỗi module khai quyền của mình trong `contracts/permissions.ts`; `platform` dựng cây quyền và vai trò mẫu từ danh sách này.
  - Kiểm quyền ở API bằng decorator `@RequirePermission('…')` (do S05 làm); giao diện ẩn/hiện theo cùng khóa.

---

## 9. Đặt tên và thư mục

- CSDL: bảng số nhiều, `snake_case`; khóa chính `id uuid`; `created_at`, `updated_at`, `created_by`; bảng theo chi nhánh có `branch_id NOT NULL`; kiểu số theo tài liệu 12 §1.1; trường chung của chứng từ theo tài liệu 00 §2.
- `apps/api/src/modules/<module>/`: `index.ts` (giao diện công khai) · `<module>.module.ts` · `controllers/` · `services/` · `handlers/` (DocumentHandler) · `queries/` (hàm đọc công khai) · `dto/` · `__tests__/`.
- `apps/web/src/features/<module>/`, `apps/pos/src/features/<chức-năng>/`; component dùng chung nằm ở `packages/ui`.
- Chữ trên giao diện: tiếng Việt, gom ở `i18n/vi` (dễ sửa câu chữ về sau). Tên chức năng, menu, phím tắt giống KiotViet (tài liệu 00 §0, 04 C1); không dùng logo, tên thương hiệu, hình ảnh của KiotViet.

---

## 10. Test bắt buộc cho mỗi loại chứng từ

1. **Đơn vị** (không CSDL): bảng tình huống cho `buildLedgerPlan` + `checkConstraints`, gồm số lẻ, làm tròn, phân bổ, khách lẻ, hủy.
2. **Tích hợp** (PostgreSQL thật): ghi → số dư đúng → bất biến xanh; hủy → bút toán đảo mang ngày hủy, ngày gốc không đổi → bất biến xanh; gửi lại cùng `Idempotency-Key` → 1 chứng từ.
3. **Đồng thời** (chứng từ có ảnh hưởng kho): ≥ 10 giao dịch song song trên cùng hàng, 2 kho cùng chi nhánh → không bán vượt tồn, không deadlock treo.
4. **API**: luồng chính + các mã lỗi chính + kiểm quyền + kiểm phạm vi chi nhánh.
5. Tiêu chí nghiệm thu trong đặc tả module → viết thành test tự động khi làm được.

---

## 11. Thay đổi hợp đồng

- Hợp đồng có số bản ở đầu file. Phiên đổi hợp đồng (theo CR đã duyệt) → tăng số bản, ghi dòng thay đổi ở mục 12, sửa cả bản trong repo `docs/thiet-ke/`.
- Thay đổi chữ ký hàm công khai ở `domain-core` / `posting-engine` → phải sửa mọi nơi đang dùng trong cùng PR (CI kiểm kiểu toàn repo sẽ báo).

## 12. Lịch sử thay đổi
| Bản | Ngày | Thay đổi |
|---|---|---|
| 1 | 22/11/2026 | Bản đầu |
| 3 | 29/11/2026 | S03: mục 3.2 ghi tên hàm thực tế của domain-core (thêm `computeDocument`, `GENERAL_PRICE_BOOK`, `replaySteps`…; quy tắc phần chênh âm của `allocate`) |
| 2 | 29/11/2026 | S01: chốt tên bảng mục 2 (`disposals` thay `damage_issues`; thêm `cash_docs`, `cash_doc_allocations`, `payment_discounts`, `debt_adjustments`, `purchase_receipt_versions`, `open_debt_items`, `daily_product_stats`, `daily_branch_metrics`…; bỏ bảng `payment_methods` → enum); mục 1 thêm lối vào `db-schema/ledger`; mục 3.2 ghi chú `SAME_BRANCH_MOVE`; mục 6 thêm `IDEMPOTENCY_KEY_REUSED`, `CASH_OVERDRAFT`; mục 8 thêm trạng thái `PROCESSING` |
