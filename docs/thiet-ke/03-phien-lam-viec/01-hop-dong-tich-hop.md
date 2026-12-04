# Hợp đồng tích hợp giữa các phần mềm (module, gói)

- Ngày lập: 22/11/2026 · Trạng thái: **bản 4** (29/11/2026 — S04 ghi giao diện thực tế của bộ ghi sổ ở mục 4). S02–S04 hiện thực hóa các giao diện ở đây. Sau S04, sửa hợp đồng chỉ qua **Yêu cầu thay đổi** (hướng dẫn chung mục 4.4).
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
| **`posting-engine`** (gói) | 12 | stock_movements, stock_balances, branch_costs, lot_balances, trạng thái product_serials, partner_ledger, debt_allocations, **open_debt_items**, customer_stats, supplier_stats, cash_vouchers (cả tự động lẫn tay), fund_daily, point_ledger, **daily_product_stats**, **daily_branch_metrics**, outbox_events, processed_client_events, cost_recalc_queue, sync_tombstones (qua trigger), **posted_documents**, **posted_doc_metrics** (CR-001) |

- Đọc chéo: module B cần dữ liệu của A → gọi **hàm truy vấn công khai** của A (ví dụ `CatalogQuery.getProductsForDocument`). Báo cáo (`reports`) được đọc thẳng mọi bảng nhưng không ghi.
- **Cột dẫn xuất** (đánh dấu ⚙ trong `01-csdl-gd1.md`) trên bảng của module khác — ví dụ `invoice_lines.unit_cost`, `*_lines.qty_returned`, `invoice_lines.refunded_*`, `transfer_lines.transfer_price`, `invoice_payments.cash_voucher_id`, `debt_adjustments.delta` — chỉ bộ ghi sổ và bộ tính lại cập nhật, module sở hữu bảng không tự sửa.
- Phiếu thu/chi tay: `cash_docs` là chứng từ của `cashbook`; dòng tiền thật vào `cash_vouchers` do bộ ghi sổ ghi (cùng mã PT/PC).
- Hóa đơn offline (CR-015, S19): `sync` nhận và chống trùng, ước tính giờ bán, ghi `offline_invoice_issues`; chứng từ dựng bằng
  `OfflineInvoiceBuilder` của `sales` (giữ nguyên tiền máy đã tính, chỉ kiểm + gắn cờ), khách tạm qua `CustomersService.create(…, { id })` của
  `partners`; ghi sổ `source = 'offline'`, `txnTime` = giờ bán ước tính. `inventory` nhận sự kiện âm kho / bù tồn → `negative_stock_alerts`.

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

## 4. Bộ ghi sổ `posting-engine` (S04 đã làm — mã nguồn `packages/posting-engine/src/types.ts` là bản chuẩn)

### 4.1 Handler của từng loại chứng từ
```ts
type Tx = pg.PoolClient                       // giao dịch đang mở; module có thể bọc drizzle(tx)
interface DocumentHandler<TDoc> {
  readonly docType: DocType                   // test dùng 'TEST_…'
  readonly replaceCodePolicy?: 'SUFFIX' | 'KEEP_WITH_VERSION'   // mặc định SUFFIX (.01/.02)
  validateStatic(doc, ctx: HandlerCtx): void                  // lỗi → ném DomainError
  lockKeys(doc): LockKeys                                     // bộ ghi sổ tự sắp thứ tự (12 §3.1)
  buildLedgerPlan(doc, snap: Snapshot, ctx): LedgerPlan       // HÀM THUẦN; dòng kho PHẢI dựng bằng buildStockLines(snap, …)
  checkConstraints(doc, plan, snap, ctx): Violation[]         // HÀM THUẦN; có sẵn checkStockAvailable, partnerDebtAfter
  saveDocument(tx, doc, assigned: { id; code; version; txnTime; replacesDocId? }): Promise<void>
  presetCode?(doc): string | undefined        // hóa đơn offline HDO-<máy>-<số>
  presetId?(doc): string | undefined
  checkCancel?(saved: SavedDocRef, snap, ctx): Violation[]    // HĐĐT, tuổi chứng từ…
  onCancelled?(tx, saved, { at; reason; replacedByDocId? }): Promise<void>   // cập nhật trạng thái bảng chứng từ của module
  onTimeChanged?(tx, saved, newTime: Date): Promise<void>     // CR-014 (S18): đổi txn_time trên bảng chứng từ (PN, THN, HD, TH, XH, XD)
}
type LockKeys = { stock: {branchId; warehouseId; productId}[]; lots?; serials?; partners?: {type:'CUSTOMER'|'SUPPLIER'; id}[]; cashLimitFunds? }
type LedgerPlan = {
  stock: PlanStockLine[]        // { warehouseId, productId, qtyChange, kind, value?, unitCost, valueChange, costAdjustment, lotId?, serialIds?, docLineId, partner? }
  partner: { type: 'CUSTOMER' | 'SUPPLIER'; partnerId; amountChange: Money; docLineId? }[]   // + = tăng nợ
  allocations: { partner; creditDocType; creditDocId; debitDocType; debitDocId; amount }[]  // phân bổ chỉ định; phần còn lại tự phân bổ cũ trước
  cash: { fundId; direction; amount; method; voucherType? /* system_code */; voucherTypeId? /* loại do người dùng chọn */;
          partner?; payerPayeeName? /* đối tượng không phải KH/NCC */; useDocCode? /* mã phiếu = mã chứng từ (PT/PC tay) */;
          affectsPnl; note? }[]                                                  // CR-005: voucherType HOẶC voucherTypeId
  points: { customerId; pointsChange; reason; docLineId? }[]
  metrics: { metric: DailyMetric; amount; method? }[]                       // → daily_branch_metrics
  productStats: { productId; column: HandlerProductColumn; amount }[]       // → daily_product_stats (qty_sold, revenue_pre_tax, cogs…)
  outbox: OutboxEvent[]
  customerSales?: { customerId; invoiced: Money; net: Money; count: number }[]  // CR-008 → customer_sale_entries + customer_stats (tổng bán, số lần mua)
  lineCostTable?: 'invoice_lines' | 'sales_return_lines' | 'purchase_return_lines'
               | 'stocktake_lines' | 'disposal_lines' | 'internal_issue_lines'
               | 'transfer_lines'   // CR-008/009/010/011: giá vốn dòng (cột ⚙) theo docLineId
  lineReturns?: { table: 'invoice_lines' | 'invoice_line_components' | 'purchase_receipt_lines'; lineId; qty; gross?; preTax?; vat?; points?;
                  expectQtyReturned? }[]   // CR-009: lũy kế "đã trả" trên dòng gốc; lệch expectQtyReturned → VERSION_CONFLICT
}
```
- Bộ ghi sổ **tự tính lại** mọi dòng kho bằng `applyStockStep` lúc ghi và đối chiếu với kế hoạch (lệch → lỗi lập trình).
- Bộ ghi sổ tự ghi: cột kho của `daily_product_stats` (qty_in/value_in/qty_out/value_out/cost_adjustment — dòng đảo trừ vào đúng nhóm của dòng gốc), `fund_daily`, phân bổ công nợ tự động (khoản có → khoản nợ cũ trước), `customer_stats`/`supplier_stats` (debt, unallocated_credit, points, oldest_open_debt_at), sự kiện `document.posted/cancelled`, `stock.negative_after_sync`, `stock.recovered`.
- `Snapshot`: `txnTime` (lấy **sau khi khóa** → đơn điệu theo từng hàng × chi nhánh; hóa đơn offline: giờ bán ước tính), `businessDate`, `stock()`, `cost()`, `lot()`, `partner()`, `fundBalance()`. Đọc khóa chưa khai → lỗi lập trình.
- Đối tác phải cùng chi nhánh với chứng từ (QĐ-09) → `BRANCH_SCOPE_DENIED`. Đối tác `DELIVERY`: chưa hỗ trợ (GĐ3).

### 4.2 Các lệnh
```ts
const engine = new PostingEngine({ pool, providers?: Partial<EngineProviders>, lockTimeoutMs = 3000, maxRetries = 3 })
engine.register(handler)                                   // để hủy theo docType
engine.post(handler, doc, meta: PostMeta): Promise<PostResult>
engine.cancel(docType, docId, meta: CancelMeta): Promise<PostResult>
engine.replace(handler, oldDocId, newDoc, meta: PostMeta): Promise<PostResult>
engine.postMany([{ handler, doc }, …], meta: PostMeta): Promise<PostResult>   // CR-009: nhiều chứng từ, 1 giao dịch (đổi hàng); result.related
engine.changeTxnTime(docType, docId, newTime: Date, meta: TimeChangeMeta): Promise<PostResult>   // CR-014 (S18): result.timeChange
engine.previewTxnTime(docType, docId, newTime: Date, actorId): Promise<TimeChangeInfo>         // CR-014: chạy thử rồi ROLLBACK
type TimeChangeMeta = { clientUuid; actorId; reason? }
type TimeChangeInfo = { docType; docId; code; oldTime; newTime; rows /* dòng sổ kho cần tính lại */; background; changedDocs: { docType; docId; code }[]; propagatedBranches: string[] }
type PostMeta = { clientUuid; actorId; branchId; deviceId?; deviceSeq?; source; txnTime? /* chỉ 'offline' */; requireShift? /* CR-012: máy bán bắt buộc có ca */; bodyHash? /* CR-044: băm thân lệnh HTTP → processed_client_events.body_hash, tầng API so khi gửi lại cùng khóa */ }
// CR-012: sau khi khóa, bộ ghi sổ hỏi ShiftProvider ca của chứng từ → saveDocument nhận `shiftId`, phiếu thu/chi ghi `cash_vouchers.shift_id`;
// hủy: phiếu đảo thuộc ca đang mở của NGƯỜI HỦY (không bắt buộc có ca).
type CancelMeta = { clientUuid; actorId; reason /* bắt buộc */; cancelLinkedVouchers: boolean; deviceId? }
type PostResult = { docId; code; status: 'POSTED' | 'CANCELLED'; version; txnTime /* ISO */; warnings; timeChange? /* CR-014 */ }
```
- Chống trùng: `processed_client_events` chèn **trong cùng giao dịch**; lệnh trùng song song chờ rồi nhận kết quả cũ; cùng khóa khác nội dung → `IDEMPOTENCY_KEY_REUSED`.
- Thử lại tối đa 3 lần khi deadlock / lỗi tuần tự hóa / hết `lock_timeout`; hết lượt mà vẫn chờ khóa → `IDEMPOTENCY_IN_PROGRESS`.
- Mọi chứng từ đã ghi sổ có 1 dòng ở `posted_documents` (CR-001) — dòng này là "dòng đầu chứng từ" khóa đầu tiên khi hủy/sửa.
- Hủy: đảo **các dòng sổ đã lưu** (kho qua `reversalStep`, công nợ, điểm, chỉ số) tại thời điểm hủy; gỡ phân bổ công nợ rồi tự phân bổ lại. `cancelLinkedVouchers = true` → phiếu đảo (cùng chiều, `reverses_voucher_id`, trừ vào `fund_daily` ngày hủy); `false` → tiền giữ lại thành khoản có/khoản nợ của đối tác (khách lẻ → `WALKIN_DEBT_NOT_ALLOWED`). Hủy chứng từ đưa hàng vào kho khi tồn hiện tại không đủ → `STOCK_INSUFFICIENT`. Tự cộng `CANCELLED_COUNT`.
- Sửa: 1 giao dịch, khóa gộp (bản cũ + bản mới) một lượt; bản mới dựng trên số dư **sau** khi đảo bản cũ; `SUFFIX` → id mới, mã `.01/.02`, bản cũ `CANCELLED` + `replaced_by_doc_id`; `KEEP_WITH_VERSION` → giữ id + mã, `version + 1` (`stock_movements.doc_version`). Phiếu thu/chi của bản cũ luôn đảo; bản mới tự lập phiếu mới.
- Bộ ghi sổ tự kiểm: kỳ khóa sổ (ngày chứng từ gốc và ngày hủy/sửa), quyền hủy theo tuổi (`CancelPolicyProvider`), chi vượt tồn quỹ khi handler khai `cashLimitFunds` (`CASH_OVERDRAFT`). HĐĐT: handler bán hàng kiểm bằng **cập nhật có điều kiện trong `onCancelled`** (trong giao dịch, sau khi khóa — 12 §4.1; `checkCancel` thuần không đọc được CSDL).
- Sửa kiểu `SUFFIX`: `onCancelled` của bản cũ chạy **trước** `saveDocument` bản mới → handler ghi `replaced_by_doc_id` của bản cũ trong `saveDocument` bản mới (khi có `replacesDocId`), không ghi trong `onCancelled` (khóa ngoại).
- Hóa đơn offline ghi vào quá khứ (CR-014): có dòng sổ sau giờ bán → tính lại giá vốn **ngay trong giao dịch** nếu ≤ `recalcInlineLimit` dòng
  (mặc định `RECALC_INLINE_LIMIT = 500`, chủ dự án chốt 01/12/2026), nhiều hơn → `cost_recalc_queue` (chạy nền, `branch_costs.is_recalculating`).
- Đổi thời gian giao dịch (QĐ-02, CR-014): chỉ `TIME_CHANGE_DOC_TYPES = PN, THN, HD, TH, XH, XD` (không CH, KK); quyền `platform.txn_time.change` kiểm ở API.
  Khóa số dư kho của chứng từ → kiểm kỳ khóa (giờ cũ + giờ mới), không làm âm tồn ở thời điểm nào (`TIME_CHANGE_NEGATIVE_STOCK`), chuỗi lan truyền qua
  phiếu chuyển không chạm kỳ khóa chi nhánh khác (`RECALC_CHAIN_LOCKED`) → dời giờ mọi dòng sổ của chứng từ (kho, công nợ, điểm, chỉ số mua, phiếu thu/chi,
  `posted_doc_metrics.business_date`, tổng hợp ngày sang ngày mới) → handler `onTimeChanged(tx, saved, newTime)` đổi giờ trên bảng chứng từ → tính lại từ
  min(giờ cũ, giờ mới) (ngay / chạy nền như trên). Nhật ký `TIME_CHANGE` có `before` / `after`. `balance_after` của sổ công nợ / điểm giữ theo thứ tự ghi sổ.
- Bộ tính lại (`recalc.ts`, 12 §5): chạy lại `applyStockStep` từ mốc; bước **dẫn xuất** lấy lại từ nguồn (dòng đảo = `reversalStep(dòng gốc)`, nhận chuyển
  `CHN` = |Σ dòng gửi| trừ phiếu `price_locked_mismatch`, trả hàng `TH` = SL × giá vốn dòng hóa đơn gốc); sửa giá vốn dòng (`writeLineCosts`), chỉ số giá vốn
  của chứng từ (dòng đảo = − chỉ số dòng gốc), tổng hợp ngày; giá gửi đổi → tính lại chi nhánh nhận từ lúc nhận (chi nhánh nhận đã khóa sổ → gắn cờ
  `transfers.price_locked_mismatch`, không lan). Loại chứng từ khác khai cách tính bằng `registerRecalcRule(docType, { lineCostTable?, costStat? })`.
- `CostRecalcWorker({ pool, batch? = 500, staleMs? })` `.drain()/.runOnce()/.start(ms)/.stop()`: nhận yêu cầu (`claimed_at`, `SKIP LOCKED`, nhận lại khi quá
  `staleMs`), khóa tư vấn theo (hàng, chi nhánh), mỗi lượt 1 giao dịch không giữ khóa `branch_costs`; lượt cuối khóa `branch_costs` rồi xóa đúng yêu cầu đã nhận
  (yêu cầu mới đến trong lúc chạy không bị mất). API chạy worker trong tiến trình (`RECALC_WORKER=1/0`).

### 4.3 Hàm đọc công khai (module khác dùng, không đọc thẳng bảng sổ)
```ts
StockQuery.onHand(db, { warehouseId?, branchId?, productIds, excludeReserved? }) → { productId; warehouseId; branchId; onHand; reserved; available }[]
StockQuery.stockCard(db, { productId, warehouseId?, branchId?, from, to, cursor?, limit?, docTypes?, reversals? }) → { items: StockMovementView[]; nextCursor }   // CR-010: lọc loại / dòng hủy
StockQuery.movementsAfter(db, { warehouseId, items: { productId, after }[], excludeDocId? }) → { productId; txnTime; docType; docId; docCode; qtyChange; isReversal }[]   // CR-010: chứng từ xen ngang khi kiểm kho
StockQuery.nonZeroInWarehouse(db, warehouseId) → { productId; onHand }[]   // CR-010: kiểm toàn bộ kho
StockQuery.branchCost(db, { branchId, productIds }) → { productId; avgCost; onHand; value; isRecalculating }[]
PartnerQuery.balance(db, { type, partnerId }) → { debt; unallocatedCredit; points? }
PartnerQuery.openDocuments(db, { type, partnerId }) → { docType; docId; code; txnTime; side; original; remaining }[]
CashQuery.fundBalance(db, { fundId, branchId?, at }) → Money
CashQuery.fundSummary(db, { fundIds, branchIds?, from, to }) → { opening; totalIn; totalOut; closing }   // CR-005, từ fund_daily
CashQuery.vouchers(db, { fundIds, branchIds?, from, to, direction?, voucherTypeId?, q?, cursor?, limit? })
    → { items: CashVoucherView[]; nextCursor }                                // CR-005; phiếu đảo cùng chiều phiếu gốc, tính số âm
PartnerQuery.ledger(db, { type, partnerId, cursor?, limit? }) → { items: PartnerLedgerView[]; nextCursor }   // CR-005, mới nhất trước
CashQuery.docVouchers(db, { docType, docId }) → CashVoucherView[]     // CR-006: phiếu thu/chi của 1 chứng từ (kể cả phiếu đảo)
CashQuery.shiftVouchers(db, shiftId) → CashVoucherView[]     // CR-012: phiếu thu/chi thuộc 1 ca (kể cả phiếu đảo); CashVoucherView thêm cancelledAt, createdAt
PartnerQuery.customerStats(db, customerIds) → Map<id, { debt; unallocatedCredit; points; totalPoints; totalInvoiced; totalNet; invoiceCount; lastPurchaseAt; oldestOpenDebtAt }>   // CR-007
PartnerQuery.aging(db, { type, branchIds, asOf, partnerId? }) → { partnerId; d0_30; d31_60; d61_90; d90p; unallocatedCredit }[]   // CR-007, theo từng chứng từ
StockQuery.nonZeroCount(db, warehouseId) → number            // CR-002: số hàng tồn ≠ 0 trong kho
```
`db` = pool hoặc giao dịch đang mở. `reports` là ngoại lệ duy nhất được đọc thẳng bảng sổ.

### 4.4 Nhà cung cấp dịch vụ (bộ ghi sổ chỉ biết giao diện)
| Giao diện | Bản có sẵn trong posting-engine | Module cài bản thật |
|---|---|---|
| `PeriodLockProvider.assertOpen(tx, branchId, txnTime)` | `dbPeriodLock` (đọc `branches.lock_date`, ngày ≤ ngày khóa → `PERIOD_LOCKED`) | platform (có thể giữ bản này) |
| `CancelPolicyProvider.check(tx, actorId, doc, at)` | `allowAllCancelPolicy`, `FakeCancelPolicy` | platform: `PlatformCancelPolicy` (chủ cửa hàng / `platform.doc_cancel.any_age` → mọi tuổi; `within_7_days` → ≤ 7 ngày; còn lại → chứng từ của mình **trong ca đang mở** (S16 — sales cài qua `setOwnDocRule`; chứng từ không gắn ca → luật "trong ngày")) |
| `ShiftProvider.resolve(tx, { actorId, branchId, at, source, required })` (CR-012) | `noShift` (không gắn ca; `required` → `SHIFT_NOT_OPEN`) | sales qua platform `PlatformShiftProvider.setResolver` (online: ca đang mở của người lập, `FOR SHARE`; offline: ca của người bán chứa giờ bán) |
| `CodeProvider.next(tx, docType, branchId)` | `dbCodes` (SEQUENCE), `testCodes` | platform: `PlatformCodes` (SEQUENCE + `code_rule`: `HD000123` / `HD261129000123` / `HD7K3QX9…`; mã danh mục SP, KH, NCC luôn tuần tự; máy bán `M001`) |
| `AuditSink.write(tx, entry)` | `dbAudit` (audit_logs, cùng giao dịch), `MemoryAudit` | platform |
| `FundResolver.cashFund(tx, branchId)`, `.fundFor(tx, method, accountId, branchId)` | `FakeFundResolver` | cashbook (handler gọi khi dựng `cash`) |

### 4.5 Outbox, bất biến, hàng đợi tính lại
- `OutboxDispatcher({ pool, sink }).runOnce()/start()` đọc bản ghi đã commit (`FOR UPDATE SKIP LOCKED`), lỗi → thử lại giãn cách; `BullMqOutboxSink(queue)` (jobId = `outbox-<id>`). Bên nhận dùng `eventId`/`dedupeKey` để chịu nhận trùng.
- `defaultInvariants()` = bất biến 1, 3, 4, 4b (chỉ số mua của khách = Σ `customer_sale_entries` — CR-008), 5, 7 (phần tổng hợp ngày), 9; `@kiot/test-kit` thêm 4a, 5a, 6 (hóa đơn), 6a (hóa đơn ↔ sổ), 7b (doanh thu chi nhánh = Σ theo hàng), 7c (số hóa đơn / doanh thu / trả hàng theo ngày ở `posted_doc_metrics` = đếm lại từ chứng từ: +1 ngày lập, −1 ngày hủy — CR-013), 10 (combo), 12 (giá trị dòng + tổng phiếu kiểm kho / xuất hủy / xuất dùng nội bộ = sổ kho — CR-010); bộ ghi sổ thêm 11 (đã trả trên dòng gốc — CR-009); module đăng ký thêm qua `InvariantRegistry.register()`. Test gọi `assertInvariants(pool)` từ `@kiot/test-kit`.
- CR-044: `defaultInvariants` thêm **11b** (phiếu trả còn hiệu lực trỏ chứng từ gốc đã hủy; SL đã trả phiếu nhập > SL nhập) và **4c** (`partner_ledger.balance_after` của phiếu điều chỉnh công nợ = `debt_adjustments.new_debt`). Hủy / sửa chứng từ gốc còn phiếu trả chưa hủy → bộ ghi sổ ném `DOC_HAS_ACTIVE_RETURNS` (sau khóa sổ, khóa dòng gốc FOR UPDATE); phiếu trả ghi vào dòng của chứng từ gốc đã hủy → `DOC_STATUS_INVALID`. Loại chứng từ có phiếu trả mới: thêm vào `RETURN_PARENTS` (`posting-engine/src/child-docs.ts`).
- `enqueueCostRecalc(tx, { productId, branchId, fromTime, reason })` — gộp vào yêu cầu chưa nhận, giữ `from_time` nhỏ nhất.
- CR-014: `defaultInvariants({ replaySample? })` thêm **9b** — bước dẫn xuất (dòng đảo, nhận chuyển) và chỉ số giá vốn của chứng từ (`cogs`, `return_cogs`, `disposal_value`, `internal_issue_value`, thừa − thiếu kiểm kho) = Σ sổ kho (dòng đảo tính bằng − dòng gốc); 9 / 9b bỏ qua cặp (hàng, chi nhánh) đang chờ tính lại. Bản lấy mẫu chạy hằng đêm ở API (`invariant_runs`).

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
| Sửa phiếu tạm | `PUT /<docs>/:id` (header `If-Match: <updatedAt>` — phiếu tạm luôn `version` 1 nên dùng `updatedAt` từ GET chi tiết; S21, CR-016) |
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
| `LOGIN_LOCKED` (429), `TWO_FACTOR_SETUP_REQUIRED` (403) | S21: sai mật khẩu nhiều lần — tạm khóa; Chủ cửa hàng phải bật 2FA trước |
| `IDEMPOTENCY_KEY_REUSED` | Cùng `Idempotency-Key` nhưng nội dung khác (so `request_hash`) |
| `DOC_STATUS_INVALID` | Thao tác không hợp với trạng thái chứng từ |
| `DOC_HAS_ACTIVE_RETURNS` (422) | CR-044: hủy / sửa hóa đơn / phiếu nhập còn phiếu trả chưa hủy (`details.returnCodes`) |
| `PERIOD_LOCKED` | Ngày chứng từ trước ngày khóa sổ |
| `CANCEL_NOT_ALLOWED_AGE` | Quá tuổi chứng từ so với quyền hủy |
| `EINVOICE_ISSUED`, `EINVOICE_PROCESSING` | Chứng từ đã/đang phát hành HĐĐT (12 §4.1) |
| `STOCK_INSUFFICIENT` | Tồn khả dụng không đủ (online), kể cả khi hủy chứng từ nhập |
| `SUPPLIER_RETURN_EXCEEDS_STOCK` | Trả NCC vượt tồn |
| `RETURN_EXCEEDS_SOLD` | Trả vượt số còn trả được của hóa đơn / phiếu nhập (CR-009) |
| `RETURN_PERIOD_EXPIRED` | Hóa đơn quá số ngày cho phép trả, thiết lập chặn (CR-009) |
| `DEBT_LIMIT_EXCEEDED` | Vượt hạn mức nợ (chế độ chặn) |
| `WALKIN_DEBT_NOT_ALLOWED` | Khách lẻ còn nợ (QĐ-13) |
| `DUPLICATE_PHONE` | SĐT đã có trong chi nhánh (QĐ-09) |
| `SERIAL_UNAVAILABLE`, `LOT_REQUIRED` | Serial không ở trạng thái hợp lệ; hàng bắt buộc chọn lô |
| `PRICE_CHANGED` | Hóa đơn online: máy chủ tính ra số khác (12 §6.6) — kèm số mới |
| `TRANSFER_HAS_DISCREPANCY` | Phiếu chuyển đang có Báo lệch |
| `TIME_CHANGE_NEGATIVE_STOCK`, `RECALC_CHAIN_LOCKED` | Đổi thời gian làm âm tồn; chuỗi lan truyền chạm kỳ khóa (12 §5) |
| `OFFLINE_DOC_NOT_SYNCED` | Thao tác trên hóa đơn offline chưa đồng bộ |
| `CASH_OVERDRAFT` | Chi vượt tồn quỹ tiền mặt (khi bật thiết lập) |
| `SHIFT_NOT_OPEN`, `SHIFT_ALREADY_OPEN`, `SHIFT_CLOSED` | Máy bán chưa mở ca; đã có ca đang mở; ca đã kết (không mở lại) (CR-012) |
| `ACCESS_TIME_DENIED`, `TWO_FACTOR_REQUIRED` | Ngoài khung giờ truy cập; cần mã 2FA (CR-002) |
| `BRANCH_INACTIVE` | Ghi dữ liệu ở chi nhánh Ngừng hoạt động (CR-002) |
| `WAREHOUSE_HAS_STOCK` | Xóa kho còn tồn ≠ 0 (CR-002) |
| `DUPLICATE_VALUE`, `ENTITY_IN_USE` | Trùng mã/tên/SĐT (vi phạm UNIQUE); xóa thứ đang được dùng (CR-002) |
| `INTERNAL_ERROR` | Lỗi hệ thống không lường trước (500) |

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

- `DocType` (contracts), theo tài liệu 00 §3: `HD`, `HDO` (hóa đơn offline), `TH` (trả hàng), `PN`, `THN`, `CH`, `CHN` (nhận hàng chuyển — cùng id + mã phiếu CH, CR-011), `KK`, `XH`, `XD`, `SX`, `PT`, `PC`, `CKTT` (chiết khấu thanh toán), `DCN`, `KC` (bàn giao ca), `DH`, `DHN`. Bảng tương ứng: `01-csdl-gd1.md` mục 12.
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
| 17 | 04/12/2026 | CR-044: mục 4.2 `PostMeta.bodyHash`; mục 4.5 bất biến 11b, 4c + chặn hủy / sửa chứng từ gốc còn phiếu trả; mục 6 mã lỗi `DOC_HAS_ACTIVE_RETURNS` |
| 16 | 01/12/2026 | S19: mục 2 luồng hóa đơn offline giữa sync / sales / partners / inventory (CR-015) |
| 15 | 01/12/2026 | S18: mục 4.2 `changeTxnTime` / `previewTxnTime`, hóa đơn offline muộn tính lại ngay ≤ 500 dòng, bộ tính lại + `registerRecalcRule`, `CostRecalcWorker`; `DocumentHandler.onTimeChanged`; mục 4.5 bất biến 9b (CR-014) |
| 14 | 01/12/2026 | S17: mục 4.5 bất biến 7c (CR-013) |
| 13 | 01/12/2026 | S16: mục 4.2 `PostMeta.requireShift`, gắn ca; mục 4.3 `CashQuery.shiftVouchers`; mục 4.4 `ShiftProvider`, luật hủy trong ca; mục 6 mã lỗi `SHIFT_*` (CR-012) |
| 12 | 30/11/2026 | S15: mục 4.1 `lineCostTable` thêm `transfer_lines`; mục 10 `DocType` thêm `CHN` (CR-011) |
| 11 | 30/11/2026 | S14: mục 4.1 `lineCostTable` thêm `stocktake_lines`, `disposal_lines`, `internal_issue_lines`; mục 4.3 `StockQuery.stockCard` lọc, `movementsAfter`, `nonZeroInWarehouse`; mục 4.5 bất biến 12 (CR-010) |
| 10 | 30/11/2026 | S13: mục 4.1 `lineReturns`, `lineCostTable` mở rộng; mục 4.2 `postMany`; mục 4.5 bất biến 11; mục 6 mã lỗi `RETURN_EXCEEDS_SOLD`, `RETURN_PERIOD_EXPIRED` (CR-009) |
| 9 | 30/11/2026 | S11: mục 4.1 `LedgerPlan.customerSales`, `LedgerPlan.lineCostTable`; ghi chú HĐĐT + `replaced_by_doc_id`; mục 4.5 bất biến 4b, 6, 6a, 7b, 10 (CR-008) |
| 8 | 30/11/2026 | S10: mục 4.3 thêm `PartnerQuery.customerStats`, `PartnerQuery.aging` (CR-007) |
| 7 | 30/11/2026 | S09: mục 4.3 thêm `CashQuery.docVouchers` (CR-006) |
| 6 | 30/11/2026 | S08: mục 4.2 dòng `cash` thêm `voucherTypeId`, `payerPayeeName`, `useDocCode` (`voucherType` thành tùy chọn); mục 4.3 thêm `CashQuery.fundSummary`, `CashQuery.vouchers`, `PartnerQuery.ledger` (CR-005) |
| 5 | 29/11/2026 | S05: mục 4.3 thêm `StockQuery.nonZeroCount`; mục 4.4 ghi bản thật của platform (`PlatformCancelPolicy`, `PlatformCodes`); mục 6 thêm mã lỗi (CR-002) |
| 1 | 22/11/2026 | Bản đầu |
| 4 | 29/11/2026 | S04: mục 4 ghi giao diện thực tế của bộ ghi sổ (thêm `productStats`, `voucherType`, `presetCode/presetId/onCancelled`, `register()`, bảng `posted_documents`, `posted_doc_metrics` — CR-001); mục 2 thêm 2 bảng |
| 3 | 29/11/2026 | S03: mục 3.2 ghi tên hàm thực tế của domain-core (thêm `computeDocument`, `GENERAL_PRICE_BOOK`, `replaySteps`…; quy tắc phần chênh âm của `allocate`) |
| 2 | 29/11/2026 | S01: chốt tên bảng mục 2 (`disposals` thay `damage_issues`; thêm `cash_docs`, `cash_doc_allocations`, `payment_discounts`, `debt_adjustments`, `purchase_receipt_versions`, `open_debt_items`, `daily_product_stats`, `daily_branch_metrics`…; bỏ bảng `payment_methods` → enum); mục 1 thêm lối vào `db-schema/ledger`; mục 3.2 ghi chú `SAME_BRANCH_MOVE`; mục 6 thêm `IDEMPOTENCY_KEY_REUSED`, `CASH_OVERDRAFT`; mục 8 thêm trạng thái `PROCESSING` |
