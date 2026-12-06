# CLAUDE.md — kiot-dvnn

App bán hàng + quản lý kho chạy web cho chuỗi 50 chi nhánh (ngành tạp hóa / siêu thị mini), học theo **nghiệp vụ**
KiotViet — không sao chép logo, tên, hình ảnh, mã nguồn KiotViet. Trả lời chủ dự án bằng **tiếng Việt, ngắn gọn, ít thuật ngữ**.
Đội phát triển: chủ dự án + Claude (QĐ-18). Chủ dự án duyệt kế hoạch từng phiên và bấm gộp PR khi CI xanh.

## 1. Bản đồ tài liệu (mâu thuẫn → lớp trên thắng)

1. `thiet-ke/00-quyet-dinh-da-chot.md` (Project — chưa chép vào repo) — quyết định đã chốt (QĐ-xx).
2. Tài liệu 12 — Quy chuẩn kỹ thuật lõi (số học, khóa, hủy/sửa, tính lại giá vốn, offline, bất biến).
3. `docs/thiet-ke/03-phien-lam-viec/01-hop-dong-tich-hop.md` — gói, bảng thuộc ai, chữ ký hàm, API, mã lỗi, sự kiện.
4. `docs/thiet-ke/04-csdl-api/01-csdl-gd1.md` + `02-api-gd1.md` — schema + API GĐ1 (khớp `packages/db-schema/migrations`).
5. Đặc tả module 00 → 11.

- Tài liệu nào chưa có trong `docs/thiet-ke/` thì đọc bản ở Project Claude "viêt lai ap dùng cho bán hàng công ty" (xem `docs/thiet-ke/README.md`).
- Hướng dẫn phiên + khối prompt từng phiên: `thiet-ke/03-phien-lam-viec/00 → 05` trong Project.

## 2. Quyết định đã chốt (1 dòng / QĐ)

- QĐ-01 Giá vốn bình quân di động theo hàng × chi nhánh; tồn theo kho.
- QĐ-02 Không đổi thời gian giao dịch về quá khứ, trừ Chủ cửa hàng; đổi thì tính lại giá vốn (mở ở lát 3). Sửa 03/12 (CR-018): chọn giờ bán lúc lập hóa đơn theo quyền `sales.invoice.change_time` (gán cho vai trò).
- QĐ-03 Online cấm bán âm kho; hóa đơn offline luôn được nhận + Cảnh báo bán âm kho. Sửa 03/12 (CR-032): thiết lập
  `allow_negative_stock` (mặc định tắt) bật → online cũng được làm âm kho (bán, chuyển, xuất hủy, hủy phiếu nhập, đổi giờ).
- QĐ-04 Chuyển hàng nhận đúng số trên phiếu; lệch → "Báo lệch", xử lý bằng chứng từ.
- QĐ-05 Kiểm kho: hàng không có trong phiếu giữ nguyên tồn; lệch = thực tế − tồn lúc đếm.
- QĐ-06 Tiền cọc đặt hàng tự trừ vào hóa đơn đầu tiên tạo từ đơn (GĐ2).
- QĐ-07 Màn hình bán ưu tiên bảng giá vừa sử dụng (theo người dùng + máy).
- QĐ-08 Mã hóa đơn offline `HDO-<mã máy>-<số>`; `.01`, `.02` chỉ cho hóa đơn bị sửa.
- QĐ-09 Khách hàng và NCC riêng từng chi nhánh; SĐT không trùng trong cùng chi nhánh.
- QĐ-10 Lô–HSD / serial bật theo hàng, điền hoặc bỏ trống đều được (GĐ2).
- QĐ-11 Hủy = ghi đảo **tại ngày hủy** (ngày gốc giữ nguyên); sửa = hủy + tạo mới, cả hai mang ngày sửa; đã phát hành HĐĐT → luôn chặn hủy/sửa.
- QĐ-12 Bước 4 (1 schema GĐ1) → 3 lát cắt dọc → chạy thử; Bước 3 song song.
- QĐ-13 Khách lẻ không bao giờ ghi nợ, không điểm, không giữ số dư.
- QĐ-14 TypeScript, NestJS, PostgreSQL + Drizzle, Redis + BullMQ, React + Vite, POS PWA, monorepo pnpm.
- QĐ-15 _(chờ chủ dự án nói "đóng băng" schema GĐ1)_.
- QĐ-16 Ngành tạp hóa: GĐ1 không bật lô (cột có sẵn). Sửa 03/12 (CR-035): Serial/IMEI bật theo **chi nhánh** (`serial_tracking_enabled` BRANCH, mặc định tắt).
- QĐ-17 VAT là thiết lập bật/tắt, mặc định tắt; hóa đơn lưu `tax_mode` lúc lập.
- QĐ-18 Chưa dùng HĐĐT (GĐ2); đội = chủ dự án + Claude.

## 3. Luật cứng — không được vi phạm

- **Không dùng `number`** cho tiền, giá, số lượng lẻ. Dùng `Money`, `Qty`, `UnitPrice`, `UnitCost`, `Value4` (decimal.js, `domain-core`).
  NUMERIC đọc từ CSDL / JSON giữ dạng **chuỗi**. ESLint chặn `parseFloat`, `Number()`, `toFixed`, `Math.round` ở domain-core, posting-engine, modules.
- Làm tròn **thành tiền dòng trước** (`line_amount = round(unit_price × qty)`) rồi mới trừ giảm giá. VNĐ nguyên đồng, ≥ 0,5 làm tròn lên.
- Phân bổ từ tổng xuống dòng: dồn phần dư vào **dòng cuối có giá trị > 0**; Σ phân bổ = tổng.
- **Chỉ `packages/posting-engine` ghi sổ** (bảng trong `@kiot/db-schema/ledger`) và cột ⚙ trong `01-csdl-gd1.md`. Module nghiệp vụ không import `db-schema/ledger` (dependency-cruiser chặn).
- Giá vốn / giá trị kho **chỉ qua `applyStockStep`**; hàm này **không bao giờ ném lỗi**; chặn nghiệp vụ nằm ở `checkConstraints`.
- Handler dựng dòng kho bằng `buildStockLines(snap, …)` (posting-engine); bộ ghi sổ tính lại và đối chiếu — lệch là lỗi. Giờ ghi sổ = `snap.txnTime` (lấy sau khi khóa), handler không tự lấy giờ.
- Test tích hợp của chứng từ gọi `assertInvariants(pool)` (`@kiot/test-kit`) sau mỗi kịch bản.
- Thứ tự khóa (12 §3.1): tạo dòng số dư thiếu trước → khóa hết `stock_balances` → rồi hết `branch_costs` (không xen kẽ) → lô → serial (UPDATE có điều kiện) → số dư đối tác (khách lẻ bỏ qua) → tổng hợp ngày. Bộ tính lại chỉ khóa `branch_costs`.
- Mọi lệnh tạo / hủy / sửa chứng từ mang `client_uuid` (`Idempotency-Key`); gửi lại → trả kết quả cũ.
  Controller đọc khóa bằng `@IdempotencyKey()` (+ `@ApiIdempotency()`); **id chứng từ = khóa đó** (bộ ghi sổ so cả id trong nội dung lệnh — CR-005).
- Không gọi dịch vụ ngoài (ngân hàng, HĐĐT…) trong giao dịch ghi sổ — dùng `outbox_events`.
- Hủy/sửa ghi đảo **tại thời điểm hủy** (QĐ-11 = B), không chạy lại sổ quá khứ.
- Hóa đơn offline: máy chủ **không tính lại tiền**, chỉ kiểm tra và gắn cờ.
- Khách lẻ (`customer_id` NULL): không khóa `customer_stats`, không ghi nợ (CHECK trong CSDL), không điểm.
- Chứng từ đã phát hành HĐĐT: không hủy, không sửa.
- Bảng danh mục đồng bộ xuống máy bán phải có cột `txid xid8` + trigger `bump_sync_txid` (danh sách `packages/db-schema/src/sync-tables.ts`; test kiểm).
- Không đặt CHECK `on_hand ≥ 0` (hóa đơn offline được làm âm kho).
- Trong `apps/api`, module A chỉ import module B qua `modules/B/index.ts`.
- Chứng từ xuất kho online: `checkConstraints` gọi `checkStockAvailable(plan, snap, ctx.source)` (kiểm sau khóa; tự bỏ qua khi
  `snap.allowNegativeStock` — CR-032). Cột ⚙ giá vốn dòng → `plan.lineCostTable`;
  chỉ số mua của khách → `plan.customerSales` (CR-008). Đọc bảng sổ: qua `*Query` của posting-engine; ngoại lệ `reports` và `sync` (chỉ SELECT).
- `domain-core` không import Node / CSDL / mạng (chạy trên trình duyệt).
- Không tự đổi quyết định đã chốt — thấy cần đổi thì hỏi chủ dự án.
- API (từ S05): mọi route cần đăng nhập trừ `@Public()`; route theo chi nhánh dùng `@RequirePermission(...)` / `@BranchScope()`
  (import từ `modules/platform`). Lỗi nghiệp vụ = `throw new DomainError(code, 'câu tiếng Việt')`. Chứng từ ghi sổ qua
  `@Inject(POSTING_ENGINE)` (1 bộ ghi sổ dùng chung đã cài provider của platform); danh mục dùng `withTx(pool, …)` + `AuditService`.
- Giao diện (từ S06): gọi API qua `@kiot/api-client` (`api.get/post/put/del`, lệnh chứng từ `api.command` tự gắn Idempotency-Key);
  ô tiền / SL / giá chỉ dùng `MoneyInput` / `QtyInput` / `PriceInput` của `@kiot/ui` (giá trị CHUỖI); lỗi hiện bằng `ErrorBanner` / `toast.error`;
  màn hình mới: thêm vào `apps/web/src/features/routes.tsx` (+ mục menu ở `lib/menu.ts` nếu cần).
- Giá vốn (từ S18): chứng từ chen vào quá khứ (đổi giờ, hóa đơn offline muộn) → bộ tính lại của posting-engine (≤ 500 dòng tính ngay, nhiều hơn
  `cost_recalc_queue` + `CostRecalcWorker`). Loại chứng từ mới có giá vốn dòng / chỉ số giá vốn → khai `RULES` trong `recalc.ts` (hoặc `registerRecalcRule`)
  và `onTimeChanged` nếu được đổi giờ; bất biến 9b kiểm.
- Hóa đơn offline (từ S19): máy bán gửi `POST /sync/offline-invoices`; số tiền máy đã tính **giữ nguyên** (`OfflineInvoiceBuilder` chỉ kiểm phép tính và
  gắn cờ "cần xem"); hóa đơn hỏng → `offline_invoice_issues` kind `ERROR`, không chặn hóa đơn sau. Máy bán: tiền / tồn đệm vẫn tính bằng `domain-core`,
  hàng đợi `db.queue` gửi theo `deviceSeq`. Cảnh báo bán âm kho do `inventory` tạo từ sự kiện outbox (cần worker sự kiện).
- Thử tải / sự cố (từ S20): đổi phần ghi sổ, tính lại giá vốn, đồng bộ → chạy `pnpm tai` (nhỏ: `--chi-nhanh 3 --ma-hang 300 --phut 0.3`),
  bất biến cuối phải 0 lỗi. Tính ngay (`recalcInline`) giữ khóa tư vấn `recalc:<hàng>:<chi nhánh>` chung với `CostRecalcWorker`; worker đang giữ
  → xếp hàng, không tính ngay. Thân lệnh tối đa 10 MB (`BODY_LIMIT`); phiếu tối đa 1.000 dòng. Pool CSDL có người nghe `error` cho cả kết nối đang dùng.
- Máy bán (từ KV01 — CR-017): không khai báo mã máy. POS vào bằng `POST /auth/handoff/exchange` (vé 60 giây từ trang quản lý, `#vao=…&cn=…`)
  hoặc `POST /auth/pos-session` (sau đăng nhập / đổi chi nhánh); máy tìm theo `installId` (localStorage `kiot.pos.installId`), chưa có → tự tạo M….
  Đổi chi nhánh = cùng máy chuyển `branch_id`, phiên mới, phiên cũ đóng; còn hóa đơn offline chờ gửi → gửi xong mới đổi. Vé `typ: 'handoff'` không dùng làm token.
- Ca làm việc (từ G2–G4 — CR-018): `shift_required` mặc định tắt (chủ dự án 03/12); máy bán chỉ hiện nút ca khi chi nhánh bật hoặc đang có ca mở.
  Kết ca lệch tiền (≠ 0) bắt buộc lý do ≥ `SHIFT_REASON_MIN` ký tự (CR-055); `shift_diff_threshold` chỉ còn đánh dấu ca cần quản lý xác nhận.
  Test cần ca thì tự bật thiết lập. Giờ bán chọn tay: `InvoicesService.create` ghi sổ rồi `engine.changeTxnTime` (không tự đặt `txn_time`).
- Khuyến mại (từ Gói 2 — CR-020): chỉ tính bằng `applyPromotions` (domain-core) ở cả máy bán và máy chủ; khuyến mại = giảm giá dòng / hóa đơn /
  dòng tặng giảm 100% mang `promotionId`, rồi `computeInvoice` như thường. Máy chủ bỏ hiệu lực khuyến mại gửi lên và áp lại (online); hóa đơn offline giữ
  nguyên. Voucher: thanh toán `VOUCHER` không qua quỹ (`fund_id` NULL, không phiếu thu), đánh dấu dùng bằng UPDATE có điều kiện trong `saveDocument`.
- Tích điểm (từ Gói 3 — CR-021): điểm tính bằng `earnPoints` (domain-core), ghi qua `plan.points` (sổ điểm `point_ledger`, chỉ bộ ghi sổ);
  thanh toán `POINTS` không qua quỹ, đủ điểm kiểm trong `checkConstraints` (sau khóa); trả hàng trừ điểm theo dòng (`computeRefund.points`); bất biến 13.
- Combo (từ Gói 4 — CR-022): công thức ở `product_formulas` (catalog ghi); combo không ghi tồn, bán / trả trừ / cộng thành phần theo công thức chụp
  lúc bán (`invoice_line_components`). Máy bán: tồn combo = `catalog.available()`, trừ tồn đệm theo `catalog.stockParts()`.
- Đặt hàng (từ Gói 5 — CR-023): phiếu đặt `DH` ghi sổ chỉ phần quỹ (phiếu thu cọc `ORDER_DEPOSIT`); hủy = đảo phiếu thu tại ngày hủy, chặn khi đã giao.
  Hóa đơn có `orderId` trừ cọc bằng thanh toán `DEPOSIT` (`fund_id` NULL) và cộng `order_lines.delivered_qty` bằng UPDATE có điều kiện trong `saveDocument`;
  hủy / sửa hóa đơn trả lại trong `onCancelled`. Khách lẻ không đặt cọc. Bất biến 14. Giao vượt số còn lại của phiếu đặt → chặn (CR-045).
- Vòng 5 (CR-025): người bán / kênh bán / ghi chú hóa đơn sửa bằng `PUT /sales/invoices/:id/info` (không ghi sổ, có audit) — mọi thay đổi tiền /
  hàng vẫn qua `replace`. Máy bán mở hóa đơn từ trang quản lý bằng `sua=` / `chep=` trong địa chỉ (`open-request.ts`); sửa thì tiền đã trả chuyển
  sang bằng `carriedPayments`. Danh sách lớn: `total` / `sums` ở trang đầu, `DataTable` có `sums`, `total`, `onSort`.
- Vòng 6 (CR-026): phiếu nhập có `supplier_invoice_no` (sửa qua `PATCH …/info`); gợi ý hàng lúc nhập dùng `GET /purchasing/purchase-receipts/product-hints`
  (tồn + giá nhập gần nhất). Thẻ kho trả `partnerName` / `txnPrice` đọc từ bảng chứng từ (không đọc bảng sổ ngoài `*Query`). Danh sách khách lọc theo
  nợ / tổng bán qua `PartnerQuery.customerStats`, mặc định mới tạo lên đầu.
- Vòng 7 (CR-027): danh sách nhiều chi nhánh (vd. `GET /sales/invoices?branchIds=`) xét quyền **từng** chi nhánh (`PermissionService.branchAccess`);
  tổng tồn danh sách hàng qua `StockQuery.sumOnHand`. Vị trí hàng (`shelfIds`) luôn theo chi nhánh đang làm.
- H10 (CR-028): chi tiết khách / NCC đọc lịch sử chứng từ qua API danh sách sẵn có (lọc `customerId` / `supplierId`); mã phiếu bấm mở
  `<danh sách>?q=<mã>` (mọi danh sách chứng từ đọc `?q=`). Bộ lọc người dùng: `useBranchUsers` + `UserSelect` (`apps/web/src/lib`).
- H11 (CR-029): tồn + giá vốn vài hàng cho màn hình lập phiếu / bảng giá qua `GET /inventory/stock-hints` (giá vốn theo `cost.view`);
  giá trị dòng trên màn hình chỉ để xem — giá trị thật do bộ ghi sổ tính lúc hoàn thành.
- H12 (CR-030): bảng dùng chung tự chia trang (15–100 dòng, nhớ ở `k.table.pageSize`) trên các dòng đã tải và tự `onLoadMore` khi cần —
  trang mới cứ truyền `hasMore` / `onLoadMore` như cũ. Lịch sử thao tác hiện câu qua `features/platform/audit-text.ts` (thêm tên trường / đối
  tượng mới vào đó). Chuyển dữ liệu: khách / NCC chi nhánh KiotViet đã ngừng phải `--chi-nhanh-cu` / `--bo-chi-nhanh-cu`, không dồn ngầm.
- H13 (CR-031): tìm hàng dùng `productMatchSql` / `productRankSql` (`modules/catalog/search-sql.ts`, hàm SQL `bo_dau`) — không dấu, nhiều từ,
  xếp hạng; máy bán dùng `hangKhop` (domain-core) cùng quy tắc. Ô tìm hàng mới: gọi `/catalog/lookup` hoặc dùng 2 hàm này, không tự viết `LIKE`.
- H14 (CR-032–034): bán khi hết tồn theo thiết lập `allow_negative_stock` (engine đọc qua `providers.stockPolicy`, gán `snap.allowNegativeStock`).
  Nợ đầu kỳ chuyển từ KiotViet mang `debtSince` (khoản nợ mở lấy ngày gốc qua `PlanPartnerLine.openSince`; ngày phiếu không đổi — QĐ-02 giữ nguyên).
  Công cụ chuyển dữ liệu tạo người dùng KiotViet ở trạng thái ngừng hoạt động — không bao giờ in / đặt mật khẩu thay chủ cửa hàng.
- Serial/IMEI (H14 — CR-035): chỉ khi chi nhánh của chứng từ bật. Service kiểm số serial bằng `serialsForLines` (catalog); handler gọi
  `applyDocSerials` trong `saveDocument` (posting-engine ghi `product_serials` + `doc_line_serials`), hủy / sửa engine tự `revertDocSerials`.
  Loại chứng từ mới có serial → khai `SerialMove` trong `saveDocument`, không tự UPDATE `product_serials`. Hóa đơn offline không kiểm serial.
- CR-036 (12/2026): ô chọn phạm vi chi nhánh ở trang báo cáo / danh sách dùng `BranchPicker` + `useBranchScope` (`apps/web/src/lib`), không tự
  làm ô "đang làm / toàn chuỗi". Báo cáo mới: thẻ tổng `SumCards` + `sums` của `DataTable`; tìm hàng qua `q` (`productMatchSql`).
  Thông báo mới (mẫu `template`) phải thêm câu vào `features/platform/notification-text.ts`; trạng thái mới thêm vào `STATUS_LABEL` (`@kiot/ui`).
- Thuế & Kế toán (CR-037): module `accounting` không ghi sổ, đọc số liệu qua `TaxBooksQuery` (reports) và `readInvoiceForEInvoice` (sales).
  Tỷ lệ thuế hộ kinh doanh chỉ ở `tax-household.ts` (domain-core). HĐĐT: đặt `invoices.e_invoice_status` = PROCESSING bằng UPDATE có điều kiện
  trong giao dịch, gọi nhà cung cấp **ngoài** giao dịch; nhà cung cấp mới = 1 lớp `EInvoiceProvider` khai trong `PROVIDERS`.
- Nhân viên (NV1 — CR-038): lương chỉ tính bằng `computePayslip` (domain-core); trả lương = phiếu chi sổ quỹ qua `CashDocsService.postCash`
  với `relatedDocType 'PAYSLIP'`, số đã trả đọc `paidByRelated` (hủy phiếu chi ở Sổ quỹ tự "còn phải trả" lại; sửa phiếu chi lương bị chặn).
  Doanh thu / hoa hồng theo `invoices.sold_by` của tài khoản liên kết nhân viên. Chấm công trong kỳ bảng lương đã chốt bị khóa.
- Thử 200 lần (CR-045): ô tìm đối tác (khách, NCC…) dùng `textMatchSql` (`modules/platform`, không dấu, nhiều từ) — không tự viết `ILIKE`.
  Handler / service không `throw new Error` cho lỗi người dùng gây ra — dùng `DomainError`. Hóa đơn offline: lỗi hệ thống 1 hóa đơn → bỏ
  khỏi kết quả (máy gửi lại), không 500 cả lô.
- Lọc nhiều điều kiện (CR-039): ô lọc danh sách chọn nhiều dùng `MultiSelect` (`@kiot/ui`, `[]` = tất cả) / `UserMultiSelect`; API nhận
  1 hoặc nhiều giá trị cách dấu phẩy — DTO `@IsUuidList()` / `@IsInList([...])`, service `idList()` + `= ANY($n)` (1 giá trị vẫn hợp lệ).
- Phân quyền (CR-040, CR-050 — như KiotViet): thêm quyền mới = khóa trong `PERMISSIONS` + đúng 1 ô của `PERMISSION_LAYOUT`
  (mục → thẻ → nhóm → cột Xem / Tạo / Chỉnh sửa / Xóa-Hủy / Khác) — test contracts bắt thiếu. Chỉ làm quyền cho tính năng app có.
  Tách / đổi khóa: thêm vào `PERMISSION_SPLITS` hoặc `PERMISSION_GRANTS_FROM` + migration chỉ THÊM dòng (mẫu `0028`), không ai mất quyền.
  "Có 1 trong các quyền": API `@BranchScope()` + kiểm tay; web `s.can('a|b')`. Danh sách nhiều chi nhánh theo 1 quyền: `PermissionService.branchesWith`.
  SĐT khách / NCC trả ra qua `maskPage` / `maskPartner` (`partners/phone-mask.ts`).
  Tab "Phân quyền khác": chứng từ / báo cáo theo người làm kiểm bằng `assertOwnDoc` / `seesOtherStaff` (`modules/platform`); khách theo
  người phụ trách `CustomersService.visibleOwners`; nhóm hàng được xem `allowedCategoryIds` (`catalog/product-group-scope.ts`).
  Thiết lập chọn nhiều: `setOf(...)` trong `SETTING_DEFS` (giá trị mảng); thiết lập mới thêm tên + mục + giải thích vào `META`
  (`features/platform/SettingsPage.tsx`, kiểu bắt buộc đủ khóa). Đổi giờ chứng từ phải gọi `assertTxnTimeChangeable`.
  Không có màn hình Máy bán hàng: quản lý theo tài khoản (Người dùng → Thiết bị đăng nhập); máy chỉ còn là mã kỹ thuật cho hóa đơn offline.
- Sổ quỹ chi nhánh (CR-041): tài khoản ngân hàng / ví "Toàn hệ thống" (`all_branches`) tự gắn chi nhánh mới; phân quyền từng tài khoản
  (`restrict_users` + `cash_fund_users`) — lọc / kiểm bằng `FundsService.list(…, viewer)` / `assertUsable(…, viewer)`. Chuyển tiền giữa chi nhánh
  = `BranchTransfersService` (phiếu chi gửi → nhận = phiếu thu vào tiền mặt chi nhánh nhận, id phiếu thu sinh sẵn); phiếu có
  `related_doc_type = 'FUND_BRANCH_TRANSFER'` không hủy / sửa tay. Sổ quỹ nhận `branchIds` (xét `cashbook.fund.view` từng chi nhánh) + `fundType`.
  CR-056: dòng `fund_branch_transfers` chỉ ghi / đổi trạng thái trong giao dịch của bộ ghi sổ (`CashDoc.branchTransfer` → `saveDocument`,
  hủy ở `onCancelled`, UPDATE có điều kiện) — không bọc `withTx` ngoài rồi gọi bộ ghi sổ. Sửa phiếu chi cũng kiểm hạn mức nợ (`debtLimit(doc, old)`).
  Hạn mức nợ chế độ chặn kiểm lần cuối SAU khóa trong `cashDocHandler.checkConstraints` (`blockDebtLimit`). Sửa phiếu gỡ phần công nợ cần
  `partners.*.debt.pay_update`. Hàng gắn thương hiệu qua `assertBrandUsable` (FOR SHARE); xóa thương hiệu khóa FOR UPDATE trước khi đếm.
  Quyền sửa / hủy phiếu thu chi qua `needVoucher` (phiếu không tính nợ: chỉ quyền Sổ quỹ; phiếu nợ làm bằng quyền Sổ quỹ → thông báo
  `cashbook.debt_voucher_changed` cho Chủ cửa hàng). Xóa hàng / bỏ đơn vị quy đổi dùng chung `softDelete` + `assertNotInCombo`; sửa / xóa hàng
  khóa trước bằng `lockFamily`; danh mục hàng tham chiếu (nhóm, thương hiệu, thành phần combo) đọc `FOR SHARE` khi lưu.
- Bán hàng (CR-057): giảm giá tay cần quyền `sales.discount.limit` (`max_discount_ratio` mặc định 0 = không quyền thì không giảm);
  hóa đơn có giảm giá tay / bán dưới giá → `SalesAlerts.discount` báo Chủ cửa hàng (đường lập hóa đơn mới phải gọi). Hóa đơn offline:
  "giá gốc" máy khai phải khớp `price_history`, không khớp → `BASE_PRICE_UNKNOWN` (báo ngay). Trả hàng: số đã hoàn đọc `refundState`
  (thu khác không hoàn trùng; phần voucher / điểm không hoàn ra tiền); khách còn nợ → trừ nợ trước (`maxCashRefund`, kiểm sau khóa);
  `refunds: []` = không chi tiền.
- Chặn gian lận (CR-054): hủy / sửa chứng từ đã hoàn thành mặc định chỉ Chủ cửa hàng — người khác cần `platform.doc_cancel.own_shift`
  / `within_7_days` / `any_age`; mỗi lần hủy / sửa bởi người khác → thông báo `doc.cancelled` (dải cảnh báo đầu trang, chỉ tắt bằng "Đã xem").
  Chứng từ mới chi / thu quỹ phải kiểm `cashbook.payment.create` / `receipt.create` + `assertUsable(…, a)`. Bán nợ cần `sales.invoice.debt`.
  Hóa đơn offline: lý do gian lận mới thêm vào `RISKY_REVIEW` (báo ngay). Test có hủy bằng người khác chủ thì cấp quyền hủy cho người đó.
  Việc nhạy cảm mới (làm mất hàng / tiền mà chủ có thể không biết) do người khác Chủ cửa hàng hoàn thành → gọi
  `NotificationService.ownerAlert` (mẫu `doc.alert`, thêm `kind` + câu ở `notification-text.ts`); cảnh báo loại này chỉ Chủ cửa hàng
  bấm "Đã xem" mới hết (trang `/alerts`). Xuất hủy / xuất nội bộ hoàn thành cần `….approve`, kiểm kho cần `inventory.stocktake.complete`.
- Chọn ngày (CR-043): ô ngày dùng `DateInput` / `DateRangePicker` (`@kiot/ui`, giá trị 'YYYY-MM-DD'), không dùng `<input type="date">`.
  Tổng quan nhận `from` / `to` (kỳ trước = cùng độ dài liền trước).
- Thử 100 lần (CR-044): chứng từ có phiếu trả (HD, PN) không hủy / sửa khi còn phiếu trả — bộ ghi sổ tự chặn theo `RETURN_PARENTS`
  (`posting-engine/src/child-docs.ts`); loại chứng từ có phiếu trả mới thêm 1 dòng ở đó. Ô số đọc từ Excel dùng `sheetNumber` (domain-core).
  Xóa khách / NCC qua `assertPartnerDeletable` (còn nợ / có chứng từ → chặn). Tên trong DTO dùng `@Trim()`; tên trường cho câu lỗi ở
  `fieldLabel` (`@kiot/contracts`). Test đụng quyền CSDL (bộ đếm, bảng mới) chạy bằng `bootApp(env, { asAppRole: true })` — bảng / sequence
  mới phải cấp quyền trong migration + `infra/scripts/quyen.sql`.
- Bảo mật (CR-046): cấp vai trò / quyền lẻ chỉ trong phạm vi quyền mình có (`assertGrantable` / `RolesService.assertScope`); sửa người dùng
  phải quản lý mọi chi nhánh của họ. HTML mẫu in lưu qua `sanitizeTemplateHtml`, khung in có `sandbox`. IP người dùng lấy bằng `clientIp(req)`.
  File Excel nhập gọi `assertXlsxSafe(buf)` trước `wb.xlsx.load`. Bí mật cấu hình lưu bằng `sealSecret` / `openSecret`. Mật khẩu mới ≥ 8 ký tự.
  Xem / chép người dùng qua `assertCanView`. Đường hầm Cloudflare vào Caddy `:8180` / `:8181` (cổng nội bộ `:80` / `:81` xóa `CF-Connecting-IP`).
- Quyền chặn ở máy chủ (CR-047): quyền khóa trên màn hình thì máy chủ cũng phải kiểm (gọi thẳng API vẫn bị chặn). Bảng giá hóa đơn qua
  `InvoicesService.priceBookProblem` (phạm vi + `sales.price_book.change`); trả không theo hóa đơn cần `sales.return.without_invoice`.
  Hóa đơn offline vượt quyền (lý do trong `RISKY_REVIEW`) → thông báo `offline.risky` ngay cho Chủ cửa hàng + người xử lý.
- Phạm vi chi nhánh (CR-048 / CR-049): danh mục dùng chung có phạm vi chi nhánh (khuyến mại, voucher, bảng hoa hồng, bảng giá, thiết lập
  SYSTEM, tài khoản quỹ, nhóm khách, nhân viên, loại thu khác) tạo / sửa / xóa qua `PermissionService.assertBranchScope` — cần quyền ở mọi
  chi nhánh trong phạm vi cũ + mới; toàn chuỗi = mọi chi nhánh. Danh mục mới có cột phạm vi chi nhánh phải gọi hàm này.
- Giao diện (12/2026): kích thước trong CSS dùng `rem` (1rem = 14px; trang quản lý tự phóng ở màn ≥ 1700px) — `px` chỉ cho
  viền 1–2px; cỡ chữ theo thang 11/12/13/14/15/16/18/20/22/24. Chuyển trang chỉ 1 hiệu ứng nhẹ (≤ 300ms, không nhòe).
- Báo cáo (từ S17): phạm vi chi nhánh qua `ReportsService.scope()` (trống / `all` / danh sách id); giá vốn, lợi nhuận chỉ trả khi có
  `cost.view` ở mọi chi nhánh trong phạm vi (không có quyền → bỏ trường). Số liệu đọc bảng tổng hợp ngày; hủy ghi âm vào ngày hủy.
  Chiều không có trong tổng hợp ngày (nhân viên, kênh bán — Gói 6) đọc chứng từ + `stock_movements` theo cùng quy tắc; test so tổng với báo cáo theo ngày.
- Chạy thật (từ S21, `infra/`, `docs/trien-khai/`): 2 bản API thay phiên khi cập nhật → **migration phải tương thích ngược** (bản API cũ vẫn chạy trên
  bảng mới: thêm cột có mặc định / bảng mới; bỏ / đổi tên cột thì tách 2 lần cập nhật). Việc nền (`RECALC_WORKER`, `NIGHTLY_CHECK`, `OUTBOX_WORKER`)
  chỉ bật ở dịch vụ `viec-nen`. Biến môi trường mới cho app → thêm vào `infra/compose.yml` (khối `x-app`) + `infra/.env.example`. Route mới mà Chủ
  cửa hàng chưa bật 2FA vẫn phải dùng được → `@AllowWithout2fa()`. Sửa phiếu tạm: GET chi tiết trả `updatedAt`, PUT nhận `@IfMatch()` →
  `checkDraftVersion` sau khi khóa dòng phiếu.
- Kiểm toán (CR-058): quyền / giá vốn của chi nhánh KHÁC chi nhánh đang làm luôn xét bằng `PermissionService.branchAccess` ở chính
  chi nhánh đó. Sửa người dùng: quyền của họ phải nằm trong quyền của mình (`assertCanEdit`). Đổi giá bán chung →
  `assertGeneralPriceScope`. Trả hàng nhập có trần giá / trần chi phí hoàn. Kiểm sau khóa đặt trong `checkConstraints`
  (vd. `SaleDoc.debtLimitBlock`). Tìm ở danh sách chứng từ dùng `textMatchSql` + `productMatchSql`. Thao tác đổi dữ liệu phải
  `audit.write` có `before`.
- CR-059 (chủ dự án 06/12): "xem giao dịch của nhân viên khác" áp cho MỌI chứng từ, 2 quyền: bán hàng `sales.other_staff.view`
  (`assertOwnDoc` / `seesOtherStaff`), nhập hàng + kho + sổ quỹ `inventory.other_staff.view` (`ownDocSql(a, [cột người])` ở danh
  sách, `assertOwnBackDoc` khi mở / sửa / hủy) — loại chứng từ mới phải làm cả hai chỗ. SĐT khách trên chứng từ không che (chỉ che
  ở danh sách / chi tiết khách theo CR-050). Thẻ kho cần `inventory.stock.view` ở chi nhánh của kho. Giá nhập trả ra qua
  `hidePurchasePrices` (`purchasing.price.view`). Thanh toán qua tài khoản quỹ: `assertUsable(…, a)` (trừ hóa đơn offline). Đồng bộ
  máy bán cần quyền bán hàng. Migration cấp sẵn quyền: chỉ cấp quyền MỚI tách ra, không cấp thêm quyền cũ cho ai. Không giữ kết nối
  pool trong lúc gọi việc khác cũng cần pool mà không giới hạn số lượt (`LOGIN_SLOTS`).
- CR-060: route mới của nhập hàng / trả hàng nhập trả ra tiền phải qua `hidePurchasePrices` (kể cả kết quả của lệnh sửa); giá giao
  dịch phiếu nhập ở thẻ kho theo `purchasing.price.view`. Hóa đơn offline vượt phân quyền tài khoản quỹ → lý do `FUND_NOT_ALLOWED`.
- CR-061 (nguyên tắc chủ dự án 06/12): kết quả chỉ trả khi người xem thỏa ĐỦ MỌI điều kiện — quyền của mục, chi nhánh của dữ
  liệu (xét ở chính chi nhánh đó), "của nhân viên khác", nhóm hàng được xem (`assertProductInScope` / `productsInScope` cho mọi
  đường trả số liệu của hàng), quyền riêng của từng số liệu (SĐT `maskPartner`, công nợ `hideDebt`, giá vốn, giá nhập, tồn kho).
  Đường xuất file / đường thứ hai tới cùng dữ liệu phải qua cùng các kiểm đó. Sửa người dùng / vai trò: không đụng được tài khoản
  nhiều quyền hơn HOẶC ít bị giới hạn hơn mình (`assertNotLessRestricted`); quyền thêm lẫn bỏ khỏi vai trò đều phải là quyền mình có.
- CR-062 (bán hàng): mức giảm giá "được giữ" từ chứng từ khác (phiếu đặt…) phải chia theo phần giao lần này, không dùng lại
  nguyên mức cho từng hóa đơn. Hóa đơn offline: mã khuyến mại máy khai phải khớp `InvoicesService.promotionAllowance` (lệch →
  `PROMOTION_NOT_MATCHED`); thu ngân ghi trên hóa đơn khác người gửi → quyền xét ở cả hai người.
- CR-063 (chủ dự án 06/12): số lượng lẻ chỉ bán / trả cho hàng có `products.allow_fraction_qty` (hàng mới đơn vị cân / đo bật sẵn;
  máy bán `allowFraction`; offline → `FRACTION_QTY`). Trả hàng giữ quà tặng → `giftCut` trừ tiền quà. Máy bán báo in tạm tính /
  bỏ giỏ / lập thấp hơn qua `POST /sales/pos-events` (`pos-events.ts`, giữ hàng đợi khi mất mạng). Cảnh báo mới cho Chủ cửa hàng:
  thêm `OwnerAlertKind` + câu ở `notification-text.ts` và `apps/pos/src/OwnerAlerts.tsx`.

## 4. Quy trình một phiên (tóm tắt hướng dẫn chung mục 5)

1. Đọc tài liệu ở mục 1 + khối prompt của phiên + `docs/ban-giao/` của các phiên phụ thuộc; chạy toàn bộ test (phải xanh).
2. Gửi kế hoạch ngắn (file tạo/sửa, giao diện công khai, danh sách test, câu hỏi) → **chờ chủ dự án đồng ý**.
3. Làm trên nhánh `sXX-ten-ngan`. Phần ghi sổ: viết test `buildLedgerPlan` + `checkConstraints` trước, code sau.
4. Chỉ sửa trong "Phạm vi được sửa" của phiên. Đổi schema / hợp đồng / module khác → `docs/yeu-cau-thay-doi/CR-xxx.md`
   (thêm vào: tự làm + ghi CR "Đã làm"; phá vỡ: dừng, hỏi chủ dự án).
5. Thấy đặc tả sai/thiếu → sửa đặc tả trước (trong `docs/thiet-ke/`), rồi mới sửa code.
6. Kết thúc khi mọi test xanh: viết `docs/ban-giao/SXX.md`, cập nhật `docs/tien-do.md` và file này nếu có quy tắc mới, mở PR.

## 5. Cấu trúc repo

```
apps/api        NestJS — module nghiệp vụ ở src/modules/<tên>/ (index.ts = giao diện công khai)
apps/web        React + Vite — màn hình quản lý
apps/pos        React + Vite + PWA — màn hình bán hàng
packages/contracts       enum, mã lỗi, khóa quyền, sự kiện, DocType
packages/domain-core     hàm thuần: tiền, làm tròn, phân bổ, thuế, applyStockStep, allocateLots, pickPriceBook
packages/db-schema       migrations/*.sql (nguồn gốc) → src/generated/schema.ts (TỰ SINH, không sửa tay)
                         lối vào: '@kiot/db-schema' (bảng module) · '@kiot/db-schema/ledger' (bảng sổ — chỉ posting-engine)
packages/posting-engine  bộ ghi sổ + bộ tính lại giá vốn
packages/api-client      client sinh từ apps/api/openapi.json
packages/ui              component React dùng chung
packages/test-kit        CSDL test, hàm tạo dữ liệu, bộ kiểm bất biến (chỉ dùng trong test)
```

## 6. Lệnh thường dùng

| Lệnh                                   | Việc                                                                                                                        |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`                         | cài đặt                                                                                                                     |
| `pnpm db:up`                           | bật PostgreSQL + Redis bằng Docker                                                                                          |
| `pnpm db:migrate` · `pnpm db:seed`     | chạy migration · tạo dữ liệu demo (admin / quanly / thungan — mật khẩu `123456`)                                            |
| `pnpm dev`                             | chạy API :3000, web :5173, POS :5174                                                                                        |
| `pnpm typecheck` · `pnpm lint`         | kiểm kiểu · ESLint + dependency-cruiser                                                                                     |
| `pnpm test` · `pnpm test:int`          | test đơn vị · test tích hợp (cần `TEST_DATABASE_URL` + `REDIS_URL`, hoặc Docker)                                            |
| `pnpm openapi`                         | sinh lại `apps/api/openapi.json` (CI bắt phải commit)                                                                       |
| `pnpm gen:api`                         | sinh lại openapi.json + kiểu `packages/api-client/src/generated/schema.ts` (CI bắt phải commit)                             |
| `pnpm e2e`                             | test giao diện Playwright (tự tạo CSDL `kiot_e2e`; máy không tải được trình duyệt: `PW_CHROMIUM=<chrome>`)                  |
| `pnpm tai`                             | thử tải: CSDL `kiot_tai`, API thật, 50 chi nhánh × 3 máy, báo p95 / chờ khóa / deadlock / bất biến (S20)                    |
| `pnpm --filter @kiot/db-schema gen`    | sinh lại schema Drizzle sau khi thêm migration (cần CSDL đã migrate)                                                        |
| `bash infra/scripts/trien-khai.sh thu` | cập nhật bản đang chạy thật không gián đoạn (`chinh` / `thu`); tình trạng: `trang-thai.sh`, khôi phục: `khoi-phuc.sh` (S21) |

## 7. Thêm thay đổi CSDL

- Thêm file `packages/db-schema/migrations/NNNN_mo-ta.sql` (không sửa file đã gộp vào main) → `pnpm db:migrate` → `pnpm --filter @kiot/db-schema gen`
  → cập nhật `src/index.ts` hoặc `src/ledger.ts` (test `schema-exports` kiểm) → cập nhật `docs/thiet-ke/04-csdl-api/01-csdl-gd1.md` + CR.
