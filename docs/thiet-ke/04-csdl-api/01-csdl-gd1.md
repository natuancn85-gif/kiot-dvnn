# Thiết kế CSDL — Giai đoạn 1

- Phiên: S01 · Ngày: 29/11/2026 · Trạng thái: **BẢN NHÁP — chờ duyệt** (khi chủ dự án nói "đóng băng": ghi "ĐÓNG BĂNG ngày …" ở đây + QĐ-15)
- Dựa trên: QĐ-01 → QĐ-18; tài liệu 12 (kiểu số §1.1, khóa §3, đồng bộ §6.5, tổng hợp §7); hợp đồng tích hợp mục 2 (bảng thuộc ai), 8 (mã chứng từ); đặc tả 00 → 11 (mục "Thực thể").
- CSDL: PostgreSQL ≥ 16. Schema viết bằng Drizzle ở `packages/db-schema` (S02) **đúng** tài liệu này; migration SQL gồm sequence + trigger ở mục 13.
- Sau khi đóng băng: thêm cột cho phép trống / index / bảng mới = thay đổi "thêm vào" (CR, phiên tự làm). Đổi tên / kiểu / xóa cột = thay đổi "phá vỡ" (hỏi chủ dự án).

---

## 0. Quy ước

### 0.1 Kiểu số (tài liệu 12 §1.1) — viết tắt dùng trong bảng
| Viết tắt | Kiểu PostgreSQL | Dùng cho | Kiểu TS (`domain-core`) |
|---|---|---|---|
| `qty` | `numeric(18,4)` | số lượng, tồn, hệ số quy đổi | `Qty` |
| `price` | `numeric(18,4)` | đơn giá bán / nhập / trả | `UnitPrice` |
| `ucost` | `numeric(18,6)` | giá vốn đơn vị, giá vốn bình quân, giá chuyển, `net_unit_price` | `UnitCost` |
| `val4` | `numeric(20,4)` | giá trị tồn kho, `value_change`, `cost_adjustment`, giá trị trên sổ kho | `Value4` |
| `money` | `numeric(18,2)` | mọi số tiền chứng từ, công nợ, quỹ (luôn nguyên đồng) | `Money` |
| `pts` | `numeric(18,2)` | điểm | `Decimal` |
| `ratio` | `numeric(9,4)` | % (giảm giá, thuế suất: 8% lưu `8.0000`) | `Decimal` |

- Migration viết thẳng `numeric(p,s)`, **không** dùng DOMAIN. Test S02 đọc `information_schema.columns` đối chiếu danh sách cột ở mục 15.2.
- Cột tiền / SL / giá: `NOT NULL DEFAULT 0` trừ khi ghi khác.

### 0.2 Kiểu khác
- `id`: `uuid` — **ứng dụng sinh UUID v7**, CSDL không đặt mặc định. Bảng sổ chỉ-chèn có thêm `seq bigint GENERATED ALWAYS AS IDENTITY` để xếp thứ tự.
- Thời gian: `timestamptz` (lưu UTC). Ngày kinh doanh: `date` = `businessDate(ts)` theo Asia/Ho_Chi_Minh, tính ở ứng dụng.
- Chuỗi: `text` (+ CHECK độ dài khi cần). Enum: `text` + `CHECK (col IN (…))`; giá trị = mã trong `packages/contracts`.
- `txid`: `xid8` — mốc đồng bộ, gán bằng trigger `bump_sync_txid` (mục 13.2).
- `jsonb` cho dữ liệu cấu hình / nhật ký.

### 0.3 Khối cột dùng chung
**Khối DM** (bảng danh mục): `id uuid PK` · `created_at timestamptz NN DEFAULT now()` · `updated_at timestamptz NN DEFAULT now()` · `created_by uuid NULL → users` · `updated_by uuid NULL → users`.
- Bảng danh mục **đồng bộ xuống máy bán** (đánh dấu ⇣) có thêm `txid xid8 NN` + index (`txid`, `id`) + trigger `bump_sync_txid`.
- Bảng danh mục có xóa mềm: `deleted_at timestamptz NULL`.

**Khối CT** (đầu chứng từ — tài liệu 00 §2):
| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | NN PK | |
| `code` | text | NN | UNIQUE (theo bảng); xem mục 13.1 |
| `branch_id` | uuid | NN | → branches |
| `status` | text | NN | CHECK theo từng bảng |
| `txn_time` | timestamptz | NN | thời gian chứng từ |
| `posted_at` | timestamptz | NULL | lúc ghi sổ |
| `created_by` / `created_at` / `updated_at` | uuid / timestamptz | NN | |
| `cancelled_by` / `cancelled_at` / `cancel_reason` | uuid / timestamptz / text | NULL | |
| `note` | text | NULL | |
| `related_doc_type` / `related_doc_id` | text / uuid | NULL | Chứng từ liên quan (QĐ-04) |
| `source` | text | NN DEFAULT 'web' | CHECK IN ('web','pos','offline','api','import') |
| `client_uuid` | uuid | NN | UNIQUE — chống tạo trùng |
| `version` | integer | NN DEFAULT 1 | khóa lạc quan (`If-Match`) |
| `replaces_doc_id` / `replaced_by_doc_id` | uuid | NULL | bản cũ ↔ bản sửa (QĐ-11) |

- Index chung mọi bảng có khối CT: (`branch_id`, `txn_time` DESC); (`status`) khi lọc nhiều.
- `warehouse_id uuid NN → warehouses` có ở mọi chứng từ kho (ghi rõ ở từng bảng).

**Khối DÒNG** (dòng chứng từ có hàng): `id uuid PK` · `<doc>_id uuid NN → đầu` (ON DELETE RESTRICT) · `line_no integer NN` · `product_id uuid NN → products` (đơn vị **bán/nhập** của dòng) · `conversion_value qty NN` (hệ số lúc lập, > 0) · `qty qty NN` (SL theo đơn vị dòng) · `base_qty qty NN` (= qty × conversion_value — đơn vị cơ bản) · `base_product_id uuid NN → products` (đơn vị cơ bản — dùng ghi sổ) · `note text NULL`. UNIQUE (`<doc>_id`, `line_no`).

### 0.4 Ai được ghi
- Cột **Chủ** ở tiêu đề mỗi nhóm bảng = module duy nhất được INSERT/UPDATE (hợp đồng mục 2). Bảng của `posting-engine` chỉ gói này ghi.
- **Cột dẫn xuất** trên bảng của module khác (ví dụ `invoice_lines.unit_cost`) chỉ `posting-engine` cập nhật — đánh dấu ⚙.
- Module `reports` chỉ đọc; tạo view riêng trong schema `reports` (lát 2).

### 0.5 Khóa ngoại
- Mặc định `ON DELETE RESTRICT`, `ON UPDATE NO ACTION`. Không xóa cứng chứng từ / danh mục có giao dịch.
- Bảng sổ tham chiếu chứng từ bằng (`doc_type`, `doc_id`) — **không** đặt FK (đa hình); đúng đắn do posting-engine + bất biến bảo đảm.

---

## 1. Module `platform` (tài liệu 01) — Chủ: platform

### 1.1 `branches` ⇣ — chi nhánh
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| Khối DM | | | | |
| `code` | text | NN | | UNIQUE; 2–4 ký tự `^[A-Z0-9]{2,4}$` |
| `name` | text | NN | | |
| `phone`, `address`, `area`, `ward`, `pickup_address` | text | NULL | | |
| `status` | text | NN | 'ACTIVE' | IN ('ACTIVE','INACTIVE') |
| `lock_date` | date | NULL | | ngày khóa sổ — chặn chứng từ có `businessDate(txn_time)` ≤ ngày này |
| `txid` | xid8 | NN | | |

### 1.2 `warehouses` ⇣ — kho
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| Khối DM | | | | |
| `branch_id` | uuid | NN | | → branches |
| `code` | text | NN | | UNIQUE (`branch_id`, `code`) |
| `name` | text | NN | | |
| `allows_direct_sale` | boolean | NN | true | hiện trên màn hình bán |
| `is_default` | boolean | NN | false | UNIQUE (`branch_id`) WHERE `is_default` |
| `status` | text | NN | 'ACTIVE' | IN ('ACTIVE','INACTIVE') |
| `txid` | xid8 | NN | | |

### 1.3 `users`
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| Khối DM | | | | |
| `username` | text | NN | | UNIQUE (lower(username)) |
| `password_hash` | text | NN | | argon2id |
| `display_name` | text | NN | | |
| `phone`, `email` | text | NULL | | |
| `status` | text | NN | 'ACTIVE' | IN ('ACTIVE','INACTIVE') |
| `is_owner` | boolean | NN | false | Chủ cửa hàng; UNIQUE WHERE `is_owner` |
| `two_factor_secret` | text | NULL | | mã hóa |
| `deleted_at` | timestamptz | NULL | | |

### 1.4 `roles` ⇣
Khối DM · `name text NN UNIQUE` · `is_system boolean NN DEFAULT false` · `txid xid8 NN`.

### 1.5 `role_permissions` ⇣ (xóa cứng → tombstone)
`role_id uuid NN → roles` · `permission_key text NN` (khóa trong `contracts/permissions.ts`) · `txid xid8 NN`. PK (`role_id`, `permission_key`).

### 1.6 `user_branch_roles` ⇣ (tombstone)
`user_id uuid NN → users` · `branch_id uuid NN → branches` · `role_id uuid NN → roles` · `txid xid8 NN`. PK (`user_id`, `branch_id`) — mỗi chi nhánh đúng 1 vai trò.

### 1.7 `user_permission_overrides` ⇣ (tombstone)
`user_id` · `branch_id` · `permission_key text NN` · `granted boolean NN` · `txid`. PK (`user_id`, `branch_id`, `permission_key`). CHECK: `permission_key <> 'platform.txn_time.change'` trừ khi user là owner — kiểm ở ứng dụng (QĐ-02).

### 1.8 `user_access_windows`
`id uuid PK` · `user_id uuid NN` · `weekday smallint NN CHECK 1..7` · `start_time time NN` · `end_time time NN`.

### 1.9 `user_product_group_scopes`
`user_id uuid NN` · `category_id uuid NN → categories`. PK (`user_id`, `category_id`).
CR-050: chỉ áp dụng khi bật `product_group_scope_enabled`; không có dòng = Tất cả nhóm hàng; có dòng → danh sách hàng / tìm nhanh / chi tiết hàng chỉ hàng thuộc các nhóm này (gồm nhóm con).

**`user_customer_staff_scopes`** (CR-050, migration 0029): `user_id uuid NN → users` · `target_user_id uuid NN → users`. PK (`user_id`, `target_user_id`).

**`products`** (CR-058, migration 0030): thêm chỉ mục duy nhất `products_code_lower_uq` trên `lower(code)` — mã hàng không trùng khác hoa / thường (chỉ tạo khi dữ liệu hiện có chưa trùng).

**`role_permissions`, `user_permission_overrides`** (CR-059, migration 0031): thêm dòng `inventory.other_staff.view` cho vai trò / quyền lẻ đang xem được phiếu nhập, kho, sổ quỹ; thêm `purchasing.price.view` cho ai đang xem được phiếu nhập / trả hàng nhập (không đổi cấu trúc).
Khi bật `owner_manager_mode`: người có `partners.customer.other_staff` thấy khách do những người này phụ trách (không có dòng = Tất cả).

### 1.10 `sessions`
`id uuid PK` · `user_id uuid NN` · `device_id uuid NULL → devices` · `refresh_token_hash text NN UNIQUE` · `ip text` · `user_agent text` · `created_at` · `expires_at timestamptz NN` · `revoked_at timestamptz NULL`. Index (`user_id`).

**`used_handoff_tickets`** (CR-045, migration 0025): `jti uuid PK` · `used_at timestamptz NN DEFAULT now()`. Mã vé chuyển phiên trang quản lý → máy bán đã dùng (mỗi vé 1 lần); dòng > 1 ngày xóa dần khi đổi vé.

### 1.11 `devices` — máy bán
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| Khối DM | | | | |
| `code` | text | NN | | UNIQUE `^M[0-9]{3,5}$` — mã máy trong `HDO-<code>-<seq>` (QĐ-08) |
| `branch_id` | uuid | NN | | |
| `name` | text | NN | | |
| `status` | text | NN | 'ACTIVE' | IN ('ACTIVE','REVOKED') |
| `last_seen_at` | timestamptz | NULL | | |
| `last_clock_offset_ms` | bigint | NULL | | giờ máy chủ − giờ máy (12 §6.3) |
| `last_device_seq` | bigint | NN | 0 | số HDO lớn nhất đã nhận |
| `install_id` | uuid | NULL | | KV01 (CR-017): mã cài đặt máy bán tự sinh → máy tự đăng ký; UNIQUE khi khác NULL. `branch_id` = chi nhánh đang bán (đổi tại chỗ) |

### 1.12 `settings` ⇣
Khối DM · `scope text NN CHECK IN ('SYSTEM','BRANCH')` · `branch_id uuid NULL` · `key text NN` · `value jsonb NN` · `txid`. UNIQUE NULLS NOT DISTINCT (`scope`, `branch_id`, `key`). CHECK (`scope`='SYSTEM') = (`branch_id` IS NULL). Danh sách khóa + giá trị mặc định: mục 14.

### 1.13 `audit_logs` — phân vùng theo tháng (`PARTITION BY RANGE (at)`)
`id bigint GENERATED ALWAYS AS IDENTITY` · `at timestamptz NN DEFAULT now()` · `user_id uuid NULL` · `branch_id uuid NULL` · `device_id uuid NULL` · `ip text` · `module text NN` · `action text NN` (CREATE/UPDATE/CANCEL/DELETE/LOGIN/EXPORT/PRINT/…) · `entity_type text NN` · `entity_id uuid NULL` · `entity_code text NULL` · `before jsonb NULL` · `after jsonb NULL`. PK (`id`, `at`). Index (`entity_type`, `entity_id`), (`branch_id`, `at`); S21 (0008): (lower(`entity_code`), `at`) WHERE `action` IN ('LOGIN','LOGIN_FAILED','LOGIN_RESET') — đếm sai mật khẩu để tạm khóa. CR-046 (0026): (`ip`, `at`) WHERE `action` = 'LOGIN_FAILED' — tạm khóa theo nơi đăng nhập. Không ai UPDATE/DELETE (REVOKE trên role ứng dụng). Role ứng dụng chạy thật: `kiot_app` (IN ROLE `app_rw`, `pg_monitor` — S21).

### 1.14 `notifications`
`id uuid PK` · `user_id uuid NN` · `branch_id uuid NULL` · `template text NN` · `data jsonb NN` · `created_at` · `read_at timestamptz NULL`. Index (`user_id`, `read_at`, `created_at` DESC).

### 1.15 `print_templates`
Khối DM · `doc_type text NN` · `name text NN` · `paper_size text NN CHECK IN ('K57','K80','A5','A4','LABEL')` · `html text NN` · `is_default boolean NN DEFAULT false` · `branch_id uuid NULL`. UNIQUE NULLS NOT DISTINCT (`doc_type`, `branch_id`) WHERE `is_default`.

---

## 2. Module `catalog` (tài liệu 02) — Chủ: catalog

### 2.1 `categories` ⇣ — nhóm hàng
Khối DM · `parent_id uuid NULL → categories` · `name text NN CHECK length ≤ 125` · `level smallint NN CHECK 1..3` · `sort_order integer NN DEFAULT 0` · `deleted_at` · `txid`. UNIQUE NULLS NOT DISTINCT (`parent_id`, lower(`name`)) WHERE `deleted_at` IS NULL.

### 2.2 `brands` ⇣ — thương hiệu
Khối DM · `name text NN` · `deleted_at` · `txid`. UNIQUE (lower(name)) WHERE deleted_at IS NULL.

### 2.3 `shelves` — vị trí
Khối DM · `name text NN UNIQUE`.

### 2.4 `products` ⇣ — hàng hóa (mỗi đơn vị tính = 1 dòng)
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| Khối DM | | | | |
| `code` | text | NN | | UNIQUE; trống khi tạo → `SP` + seq |
| `barcode` | text | NULL | | mã vạch chính; UNIQUE WHERE NOT NULL AND deleted_at IS NULL |
| `name` | text | NN | | |
| `full_name` | text | NN | | tên + thuộc tính + đơn vị (tìm kiếm) |
| `type` | text | NN | 'GOODS' | IN ('GOODS','SERVICE','COMBO') |
| `category_id` | uuid | NN | | → categories |
| `brand_id` | uuid | NULL | | → brands |
| `master_product_id` | uuid | NULL | | hàng cùng loại (biến thể) → products |
| `master_unit_id` | uuid | NULL | | NULL = đây là đơn vị cơ bản; khác NULL → đơn vị cơ bản (→ products) |
| `unit_name` | text | NN | '' | |
| `conversion_value` | qty | NN | 1 | > 0; = 1 khi `master_unit_id` NULL |
| `base_price` | price | NN | 0 | = Bảng giá chung |
| `weight` | qty | NULL | | gram |
| `allows_sale` | boolean | NN | true | bán trực tiếp |
| `is_reward_point` | boolean | NN | true | (GĐ2) |
| `is_lot_tracked`, `lot_required` | boolean | NN | false | QĐ-10, QĐ-16 |
| `is_serial_tracked`, `serial_required` | boolean | NN | false | |
| `is_manufactured` | boolean | NN | false | (GĐ2) |
| `vat_rate_sale`, `vat_rate_purchase` | ratio | NULL | | NULL = theo mặc định cửa hàng |
| `vat_category_sale` | text | NULL | | IN ('RATE','KCT','KKKNT') — KCT/KKKNT không tính thuế |
| `apply_tax_reduction` | boolean | NN | false | |
| `min_qty`, `max_qty` | qty | NULL | | định mức (đơn vị cơ bản) |
| `description` | text | NULL | | |
| `image_url` | text | NULL | ≤ 1000 ký tự | ảnh đại diện (migration 0011, CR-019): `/api/v1/catalog/anh/<tên>` hoặc `https://…`; áp cho cả đơn vị quy đổi |
| `status` | text | NN | 'ACTIVE' | IN ('ACTIVE','INACTIVE') — ngừng kinh doanh toàn hệ thống |
| `deleted_at` | timestamptz | NULL | | hiển thị `{DEL}` |
| `txid` | xid8 | NN | | |

CHECK: `master_unit_id IS NULL OR master_unit_id <> id`; `NOT is_serial_tracked OR conversion_value = trunc(conversion_value)`; `type <> 'COMBO' OR (NOT is_lot_tracked AND NOT is_serial_tracked)`.
Index: (`category_id`), (`master_unit_id`), (`master_product_id`), GIN trigram trên lower(`full_name`) và `code` (extension `pg_trgm`), (`txid`, `id`).

### 2.5 `product_barcodes` ⇣ (tombstone) — mã vạch phụ
`id uuid PK` · `product_id uuid NN` · `barcode text NN` · `txid`. UNIQUE (`barcode`).

### 2.6 `product_attributes` ⇣ (tombstone)
`id uuid PK` · `product_id uuid NN` · `name text NN` · `value text NN` · `txid`. UNIQUE (`product_id`, `name`).

### 2.7 `product_images`
`id uuid PK` · `product_id uuid NN` · `url text NN` · `sort_order integer NN DEFAULT 0`.

### 2.8 `product_shelves`
`product_id` · `branch_id` · `shelf_id`. PK (3 cột).

### 2.9 `product_branch_status` ⇣ — ngừng kinh doanh theo chi nhánh
`product_id uuid NN` · `branch_id uuid NN` · `allows_sale boolean NN` · `txid`. PK (`product_id`, `branch_id`).

### 2.10 `product_formulas` ⇣ (tombstone) — combo / định mức (combo dùng từ Gói 4 — CR-022)
`id uuid PK` · `product_id uuid NN` (combo/thành phẩm) · `component_id uuid NN → products` · `quantity qty NN CHECK > 0` · `txid`. UNIQUE (`product_id`, `component_id`). CHECK `product_id <> component_id`.
Gói 4: combo (`products.type = 'COMBO'`) có 1–50 thành phần, thành phần là hàng thường (không phải combo), không có đơn vị quy đổi / lô / serial; combo không ghi tồn, bán → trừ thành phần (`invoice_line_components` chụp công thức lúc bán).

### 2.11 `price_books` ⇣ — bảng giá (Bảng giá chung = `products.base_price`, không có dòng ở đây)
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| Khối DM | | | | |
| `name` | text | NN | | UNIQUE |
| `start_at`, `end_at` | timestamptz | NULL | | hiệu lực |
| `status` | text | NN | 'ACTIVE' | IN ('ACTIVE','INACTIVE') |
| `base_source` | text | NULL | | IN ('GENERAL','PRICEBOOK','COST','LAST_PURCHASE'); NULL = nhập tay |
| `base_price_book_id` | uuid | NULL | | → price_books (khi `PRICEBOOK`) |
| `formula_level` | smallint | NN | 0 | 0 = tay, 1, 2 — CHECK ≤ 2 (tài liệu 02 B2) |
| `formula_type` | text | NULL | | IN ('PERCENT','AMOUNT') |
| `formula_value` | price | NULL | | ±; % lưu dạng số % |
| `rounding` | text | NN | 'NONE' | IN ('NONE','UNIT','TEN','HUNDRED','THOUSAND','TEN_THOUSAND') |
| `auto_update`, `auto_add_products` | boolean | NN | false | |
| `outside_rule` | text | NN | 'ALLOW_WARN' | IN ('ALLOW_WARN','DENY') |
| `is_updating` | boolean | NN | false | đang chạy nền cập nhật giá |
| `txid` | xid8 | NN | | |

### 2.12 `price_book_scopes` ⇣ (tombstone)
`id uuid PK` · `price_book_id uuid NN` · `scope_type text NN CHECK IN ('BRANCH','CUSTOMER_GROUP','USER')` · `scope_id uuid NN` · `txid`. UNIQUE (`price_book_id`, `scope_type`, `scope_id`). Không có dòng nào = toàn hệ thống.

### 2.13 `price_book_items` ⇣ (tombstone)
`price_book_id uuid NN` · `product_id uuid NN` · `price price NN CHECK ≥ 0` · `txid`. PK (`price_book_id`, `product_id`).

### 2.14 `price_history`
`id bigint IDENTITY PK` · `price_book_id uuid NULL` (NULL = bảng giá chung) · `product_id uuid NN` · `old_price price NULL` · `new_price price NN` · `changed_by uuid NN` · `changed_at timestamptz NN DEFAULT now()`. Index (`product_id`, `changed_at` DESC).

### 2.15 `user_device_prefs` — bảng giá vừa dùng (QĐ-07)
`user_id uuid NN` · `device_id uuid NN` · `last_price_book_id uuid NULL` (NULL = bảng chung) · `updated_at`. PK (`user_id`, `device_id`).

### 2.16 `product_lots` — lô (GĐ2, tạo sẵn — QĐ-16)
Khối DM · `product_id uuid NN` · `lot_name text NN` · `expiry_date date NULL`. UNIQUE (`product_id`, `lot_name`).

### 2.17 `product_serials` — serial (GĐ2, tạo sẵn)
Khối DM · `product_id uuid NN` (đơn vị cơ bản) · `serial text NN` · `status text NN DEFAULT 'IN_STOCK'` ⚙ IN ('IN_STOCK','IN_TRANSIT','SOLD','RETURNED_TO_SUPPLIER','DISPOSED','LOST') · `warehouse_id uuid NULL` ⚙ · `last_doc_type text NULL` ⚙ · `last_doc_id uuid NULL` ⚙. UNIQUE (`product_id`, `serial`). ⚙ = chỉ posting-engine cập nhật bằng UPDATE có điều kiện trạng thái (12 §3.1 bước 3).

**CR-035 (migration 0017):** dùng thật khi chi nhánh bật `serial_tracking_enabled`. Serial nhập lại được khi bản cũ đã ra khỏi kho
(SOLD / RETURNED_TO_SUPPLIER / DISPOSED / LOST). So trùng không phân biệt hoa thường.

### 2.18 `doc_line_serials` — serial đi theo dòng chứng từ (CR-035) ⚙
`id uuid PK` · `doc_type text NN` · `doc_id uuid NN` · `doc_version int NN DEFAULT 1` · `line_id uuid NULL` · `product_id uuid NN` (đơn vị cơ bản) ·
`serial text NN` · `from_status text NULL` (NULL = serial mới tạo — nhập hàng / khai báo) · `from_warehouse_id uuid NULL` · `to_status text NN` ·
`to_warehouse_id uuid NULL` · `reversed_at timestamptz NULL` · `created_at`. Chỉ posting-engine ghi (`applyDocSerials` / `revertDocSerials`):
hủy / sửa chứng từ đảo từng dòng theo thứ tự ngược (serial đã đi tiếp ở chứng từ khác → `SERIAL_UNAVAILABLE`). Khai báo serial cho hàng
đang tồn ghi `doc_type = 'KBS'`. Đọc để hiện: `serialsOfDoc(q, loại, id)`.

Cột thêm: `purchase_receipt_lines.serials text[] NULL`, `transfer_lines.serials text[] NULL` — serial đã nhập trên phiếu (cả phiếu tạm);
migration 0018: `disposal_lines.serials`, `internal_issue_lines.serials` (cùng nghĩa).

---

## 3. Module `partners` (tài liệu 05 D2, 06) — Chủ: partners

### 3.1 `customers` ⇣ (theo chi nhánh — QĐ-09)
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| Khối DM | | | | |
| `code` | text | NN | | UNIQUE toàn hệ thống; `KH` + seq |
| `branch_id` | uuid | NN | | chi nhánh tạo, không đổi |
| `name` | text | NN | | |
| `phone` | text | NULL | | chuẩn hóa số; **UNIQUE (`branch_id`, `phone`)** WHERE phone NOT NULL AND deleted_at IS NULL |
| `sub_phone`, `email`, `address`, `area`, `ward` | text | NULL | | |
| `birth_date` | date | NULL | | |
| `gender` | text | NULL | | IN ('MALE','FEMALE','OTHER') |
| `type` | text | NN | 'PERSON' | IN ('PERSON','ORGANIZATION') |
| `organization`, `tax_code`, `id_number`, `passport` | text | NULL | | |
| `facebook` | text | NULL | | KV-044 (migration 0035) |
| `einvoice_info` | jsonb | NULL | | tên người mua, đơn vị, địa chỉ, email, SĐT, mã ĐVQHNS, ngân hàng, STK (GĐ2) |
| `owner_user_id` | uuid | NULL | | người phụ trách |
| `debt_limit` | money | NULL | | hạn mức số tiền |
| `debt_days_limit` | integer | NULL | | hạn mức số ngày |
| `client_uuid` | uuid | NULL | | UNIQUE WHERE NOT NULL — khách tạo tạm offline (12 §6.2) |
| `merged_into_id` | uuid | NULL | | khách tạm đã gộp vào khách có sẵn |
| `note` | text | NULL | | |
| `status` | text | NN | 'ACTIVE' | IN ('ACTIVE','INACTIVE') |
| `deleted_at` | timestamptz | NULL | | |
| `txid` | xid8 | NN | | |

Index: (`branch_id`, `txid`, `id`) — đồng bộ theo chi nhánh; GIN trigram (lower(name)); (`branch_id`, `phone`).
Không có hồ sơ "Khách lẻ" (QĐ-13): `invoices.customer_id` NULL.

### 3.2 `customer_groups` ⇣
Khối DM · `name text NN UNIQUE` · `discount money NULL` · `discount_ratio ratio NULL` · `owner_user_id uuid NULL` · `auto_update boolean NN DEFAULT false` · `conditions jsonb NULL` · `branch_scope uuid[] NULL` (NULL = toàn chuỗi) · `note text` · `deleted_at` · `txid`. CHECK không đồng thời `discount` và `discount_ratio`.

### 3.3 `customer_group_members` ⇣ (tombstone)
`group_id uuid NN` · `customer_id uuid NN` · `source text NN CHECK IN ('AUTO','MANUAL')` · `removed boolean NN DEFAULT false` (gỡ tay — không tự thêm lại) · `created_at` · `txid`. PK (`group_id`, `customer_id`).

### 3.4 `suppliers` (theo chi nhánh — QĐ-09)
Khối DM · `code text NN UNIQUE` (`NCC` + seq) · `branch_id uuid NN` · `name text NN` · `phone text NULL` — **UNIQUE (`branch_id`, `phone`)** WHERE phone NOT NULL AND deleted_at IS NULL · `email`, `address`, `area`, `ward`, `organization`, `tax_code`, `contact_name` text NULL · `group_id uuid NULL → supplier_groups` · `payment_terms_days integer NULL` · `note` · `status text NN DEFAULT 'ACTIVE'` · `deleted_at`.

### 3.5 `supplier_groups`
Khối DM · `name text NN UNIQUE`.

---

## 4. Module `cashbook` (tài liệu 07) — Chủ: cashbook

### 4.1 `cash_funds` ⇣ — quỹ
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| Khối DM | | | | |
| `type` | text | NN | | IN ('CASH','BANK','WALLET') |
| `branch_id` | uuid | NULL | | bắt buộc với CASH; UNIQUE (`branch_id`) WHERE type='CASH' — 1 quỹ tiền mặt / chi nhánh |
| `name` | text | NN | | |
| `bank_name`, `account_number`, `account_name` | text | NULL | | BANK / WALLET |
| `qr_notify_registered` | boolean | NN | false | GĐ2 |
| `status` | text | NN | 'ACTIVE' | |
| `all_branches` | boolean | NN | false | CR-041: phạm vi "Toàn hệ thống" — `cash_fund_branches` luôn đủ mọi chi nhánh, chi nhánh tạo sau tự thêm |
| `restrict_users` | boolean | NN | false | CR-041: chỉ người trong `cash_fund_users` (+ chủ cửa hàng) thấy / lập phiếu / lọc sổ quỹ |
| `note` | text | NULL | | CR-041 |
| `txid` | xid8 | NN | | |

CHECK (`type`='CASH') = (`branch_id` IS NOT NULL).

### 4.2 `cash_fund_branches` ⇣ (tombstone) — tài khoản dùng ở chi nhánh nào
`fund_id` · `branch_id` · `txid`. PK (`fund_id`, `branch_id`).

### 4.2a `cash_fund_users` — phân quyền tài khoản (CR-041)
`fund_id` · `user_id` · `created_at`. PK (`fund_id`, `user_id`). Chỉ có nghĩa khi `cash_funds.restrict_users`.

### 4.2b `fund_branch_transfers` — chuyển tiền giữa chi nhánh (CR-041)
`id` (= Idempotency-Key lúc gửi) · `code` UNIQUE (`CTQ000001`) · `from_branch_id`, `to_branch_id` (CHECK khác nhau) · `from_fund_id` ·
`to_fund_id` NULL (tiền mặt chi nhánh nhận) · `amount numeric(18,2) > 0, nguyên đồng` · `status` IN ('SENT','RECEIVED','CANCELLED') · `note` ·
`send_doc_id` → cash_docs (phiếu chi ở chi nhánh gửi) · `receive_doc_id` (id phiếu thu sinh sẵn lúc gửi) · `sent_by/at`, `received_by/at`,
`cancelled_by/at`, `cancel_reason`. Không phải bảng sổ: ghi sổ là 2 phiếu `cash_docs` có `related_doc_type = 'FUND_BRANCH_TRANSFER'`.

### 4.3 `cash_voucher_types` — loại thu / chi
Khối DM · `name text NN` · `direction text NN CHECK IN ('IN','OUT')` · `system_code text NULL UNIQUE` (OPENING_BALANCE, DEBT_COLLECTION, SUPPLIER_PAYMENT, FUND_TRANSFER, FUND_BRANCH_OUT / FUND_BRANCH_IN (CR-041), BANK_DEPOSIT, SALE, PURCHASE, REFUND…) · `default_business_result boolean NN DEFAULT false` · `status`.

### 4.4 `cash_docs` — phiếu thu / chi **tay** (PT, PC) + thanh toán công nợ
Khối CT (code `PT…`/`PC…`; status IN ('COMPLETED','CANCELLED')) +
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| `doc_type` | text | NN | | IN ('PT','PC') |
| `fund_id` | uuid | NN | | → cash_funds |
| `voucher_type_id` | uuid | NN | | → cash_voucher_types |
| `method` | text | NN | 'CASH' | IN ('CASH','BANK_TRANSFER','CARD','WALLET','QR') |
| `amount` | money | NN | | CHECK > 0, nguyên đồng |
| `partner_type` | text | NULL | | IN ('CUSTOMER','SUPPLIER','USER','DELIVERY','OTHER') |
| `partner_id` | uuid | NULL | | KH/NCC phải cùng `branch_id` (kiểm ở handler) |
| `payer_payee_name` | text | NULL | | |
| `business_result` | boolean | NN | false | hạch toán KQKD |
| `allocation_mode` | text | NN | 'NONE' | IN ('NONE','AUTO_OLDEST','MANUAL') — thanh toán công nợ |
| `linked_doc_id` | uuid | NULL | | cặp chuyển quỹ (→ cash_docs) |
| `shift_id` | uuid | NULL | | → shifts |

### 4.5 `cash_doc_allocations` — phân bổ người dùng chọn (khi `allocation_mode`='MANUAL')
`id uuid PK` · `cash_doc_id uuid NN` · `target_doc_type text NN` · `target_doc_id uuid NN` · `amount money NN CHECK > 0`. Bảng ý định; phân bổ thật ở `debt_allocations` (posting-engine).

### 4.6 `payment_discounts` — chiết khấu thanh toán (CKTT)
Khối CT (code `CKTT…`) + `partner_type text NN IN ('CUSTOMER','SUPPLIER')` · `partner_id uuid NN` · `amount money NN CHECK > 0` · `allocation_mode text NN DEFAULT 'NONE'`.

### 4.7 `debt_adjustments` — điều chỉnh công nợ (DCN)
Khối CT (code `DCN…`) + `partner_type` · `partner_id` · `new_debt money NN` (giá trị nợ sau điều chỉnh) · `delta money NN` ⚙ (posting-engine ghi = mới − cũ lúc ghi sổ). · `debt_since date NULL` (CR-033: "nợ từ ngày" — ngày phát sinh gốc khi nhập nợ đầu kỳ; khoản nợ mở `open_debt_items.doc_time` lấy ngày này, ngày phiếu giữ nguyên).

---

## 5. Module `purchasing` (tài liệu 05) — Chủ: purchasing

### 5.1 `purchase_cost_types` — loại chi phí nhập
Khối DM · `code text NN UNIQUE` · `name text NN` · `kind text NN CHECK IN ('SUPPLIER','OTHER')` · `value money NULL` · `value_ratio ratio NULL` · `auto_apply boolean NN DEFAULT false` · `refundable boolean NN DEFAULT false` · `status` · `sort_order integer NN DEFAULT 0`. CHECK đúng 1 trong `value` / `value_ratio`.

### 5.2 `purchase_cost_type_branches`
`cost_type_id` · `branch_id`. PK. Không có dòng = toàn hệ thống.

### 5.3 `purchase_receipts` — phiếu nhập (PN)
Khối CT (status IN ('DRAFT','COMPLETED','CANCELLED')) +
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| `warehouse_id` | uuid | NN | | |
| `supplier_id` | uuid | NULL | | cùng chi nhánh |
| `purchase_order_id` | uuid | NULL | | GĐ2 (chưa FK) |
| `version_no` | integer | NN | 1 | tăng khi "Mở phiếu" (mã giữ nguyên) |
| `total_goods` | money | NN | 0 | Σ `line_amount − line_discount` |
| `discount` | money | NN | 0 | giảm giá phiếu (số tiền đã quy đổi) |
| `discount_ratio` | ratio | NULL | | nếu nhập % |
| `supplier_costs` | money | NN | 0 | chi phí trả NCC |
| `other_costs` | money | NN | 0 | chi phí trả bên thứ ba |
| `total_payable` | money | NN | 0 | cần trả NCC = total_goods − discount + supplier_costs |
| `paid` | money | NN | 0 | tiền trả NCC lần này |
| `debt` | money | NN | 0 | tính vào công nợ = total_payable − paid |
| `paid_fund_id` | uuid | NULL | | quỹ chi |
| `paid_method` | text | NULL | | |
| `received_by` | uuid | NULL | | người nhập |
| `supplier_invoice_no` | text | NULL | | số hóa đơn đầu vào của NCC (vòng 6 — CR-026, migration 0014) |

UNIQUE (`code`) — mã giữ nguyên qua các phiên bản: bản cũ chuyển vào `purchase_receipt_versions`, dòng đầu được cập nhật tại chỗ (xem 5.6). Index (`supplier_id`, `txn_time`).

### 5.4 `purchase_receipt_lines`
Khối DÒNG +
| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `unit_price` | price | NN | đơn giá nhập |
| `line_amount` | money | NN | làm tròn(unit_price × qty) |
| `line_discount` | money | NN | |
| `line_discount_ratio` | ratio | NULL | |
| `allocated_discount` | money | NN | phân bổ giảm giá phiếu |
| `allocated_cost` | money | NN | phân bổ chi phí (cả 2 loại) |
| `stock_value` | val4 | NN | v = line_amount − line_discount − allocated_discount + allocated_cost |
| `unit_cost_in` | ucost | NN | stock_value ÷ base_qty |
| `lot_id` | uuid | NULL | GĐ2 |
| `qty_returned` | qty | NN DEFAULT 0 | ⚙ tổng đã trả NCC (đơn vị dòng) |

### 5.5 `purchase_receipt_costs`
`id uuid PK` · `receipt_id uuid NN` · `cost_type_id uuid NN` · `value money NN` · `value_ratio ratio NULL` · `is_supplier_expense boolean NN` · `refundable boolean NN`.

### 5.6 `purchase_receipt_versions` — lịch sử "Mở phiếu"
`id uuid PK` · `receipt_id uuid NN` · `version_no integer NN` · `snapshot jsonb NN` (đầu + dòng + chi phí của phiên bản cũ) · `replaced_at timestamptz NN` · `replaced_by uuid NN`. UNIQUE (`receipt_id`, `version_no`).
- Khi mở phiếu: posting-engine `replace` với `replaceCodePolicy = 'KEEP_WITH_VERSION'`: đảo sổ dòng cũ (theo `doc_id` + `version_no` cũ), lưu snapshot, ghi đè dòng, `version_no`+1, ghi sổ mới. Dòng sổ mang `doc_version` (mục 9.1).

### 5.7 `purchase_returns` — trả hàng nhập (THN)
Khối CT (status IN ('DRAFT','COMPLETED','CANCELLED')) + `warehouse_id uuid NN` · `purchase_receipt_id uuid NULL` (NULL = trả nhanh) · `supplier_id uuid NULL` · `total_return money NN` · `refundable_costs money NN DEFAULT 0` · `supplier_paid money NN DEFAULT 0` · `paid_fund_id uuid NULL` · `paid_method text NULL` · `debt_change money NN DEFAULT 0` · `returned_by uuid NULL`.

### 5.8 `purchase_return_lines`
Khối DÒNG + `purchase_receipt_line_id uuid NULL` · `return_price price NN` · `return_value money NN` (= làm tròn(return_price × qty)) · `lot_id uuid NULL` · `unit_cost ucost NN DEFAULT 0` ⚙ · `value_change val4 NN DEFAULT 0` ⚙ · `cost_adjustment val4 NN DEFAULT 0` ⚙.

---

## 6. Module `sales` (tài liệu 04) — Chủ: sales

### 6.1 `sale_channels` ⇣
Khối DM · `name text NN UNIQUE` · `is_default boolean NN DEFAULT false` · `txid`.

### 6.2 `surcharge_types` ⇣ — thu khác
Khối DM · `code text NN UNIQUE` · `name text NN` · `value money NULL` · `value_ratio ratio NULL` · `auto_apply boolean NN DEFAULT false` · `refundable boolean NN DEFAULT false` · `branch_scope uuid[] NULL` · `status` · `txid`.

### 6.3 `shifts` — ca (mã KC = phiếu bàn giao ca)
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| `id` | uuid | NN | | PK |
| `code` | text | NN | | UNIQUE `KC` + seq |
| `branch_id`, `user_id` | uuid | NN | | |
| `device_id` | uuid | NULL | | |
| `status` | text | NN | 'OPEN' | IN ('OPEN','CLOSED') — UNIQUE (`user_id`, `branch_id`) WHERE status='OPEN' |
| `opened_at` | timestamptz | NN | | |
| `closed_at` | timestamptz | NULL | | |
| `opening_cash` | money | NN | 0 | |
| `expected_cash`, `actual_cash`, `difference` | money | NULL | | chốt lúc đóng, bất biến |
| `difference_reason` | text | NULL | | |
| `note` | text | NULL | | |
| `confirmed_by` | uuid | NULL | | quản lý xác nhận chênh lệch |
| `created_at`, `updated_at` | timestamptz | NN | | |

### 6.4 `shift_totals` — chốt lúc đóng ca
`shift_id uuid NN` · `kind text NN CHECK IN ('SALE','RECEIPT','PAYMENT','RETURN')` · `method text NN` · `amount money NN`. PK (`shift_id`, `kind`, `method`).

### 6.5 `shift_cash_counts`
`shift_id` · `denomination integer NN` · `count integer NN CHECK ≥ 0`. PK (`shift_id`, `denomination`).

### 6.6 `invoices` — hóa đơn (HD, HDO)
Khối CT (status IN ('COMPLETED','PROCESSING','FAILED_DELIVERY','CANCELLED'); code `HD000123`, `HDO-M017-000045`, bản sửa `.01`) +
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| `doc_type` | text | NN | 'HD' | IN ('HD','HDO') |
| `warehouse_id` | uuid | NN | | |
| `customer_id` | uuid | NULL | | NULL = khách lẻ (QĐ-13) |
| `sold_by` | uuid | NN | | người bán |
| `cashier_id` | uuid | NN | | người tạo |
| `price_book_id` | uuid | NULL | | NULL = bảng giá chung |
| `order_id` | uuid | NULL | | GĐ2 |
| `shift_id` | uuid | NULL | | |
| `sale_channel_id` | uuid | NULL | | |
| `device_id` | uuid | NULL | | |
| `device_seq` | bigint | NULL | | UNIQUE (`device_id`, `device_seq`) WHERE doc_type='HDO' |
| `device_sold_at` | timestamptz | NULL | | giờ trên máy (offline) |
| `synced_at` | timestamptz | NULL | | |
| `catalog_txid` | xid8 | NULL | | mốc danh mục máy bán dùng |
| `clock_suspect` | boolean | NN | false | nghi sai giờ máy |
| `tax_mode` | text | NN | 'NONE' | IN ('INCLUSIVE','EXCLUSIVE','NONE') — QĐ-17 |
| `is_tax_inclusive` | boolean | NN | false | |
| `total_goods` | money | NN | | Σ line_amount |
| `line_discount_total` | money | NN | 0 | Σ line_discount |
| `discount` | money | NN | 0 | giảm giá hóa đơn (tiền) |
| `discount_ratio` | ratio | NULL | | |
| `promotion_id` | uuid | NULL | | khuyến mại của giảm giá hóa đơn (migration 0012, CR-020) |
| `pre_tax_total`, `vat_total`, `gross_total` | money | NN | | Σ cột dòng |
| `surcharge_total` | money | NN | 0 | thu khác |
| `total` | money | NN | | khách cần trả = gross_total + surcharge_total |
| `paid` | money | NN | 0 | Σ invoice_payments |
| `debt` | money | NN | 0 | ghi nợ = total − paid khi > 0; CHECK `customer_id IS NOT NULL OR debt = 0` |
| `customer_given` | money | NULL | | tiền khách đưa (tiền mặt) |
| `change_amount` | money | NN | 0 | tiền thừa trả khách |
| `cash_rounding` | money | NN | 0 | chênh làm tròn tiền mặt |
| `points_earned`, `points_used` | pts | NN | 0 | GĐ2 |
| `e_invoice_status` | text | NN | 'NONE' | IN ('NONE','DRAFT','PROCESSING','ISSUED','SENT','ACCEPTED','REJECTED','ERROR') |
| `edited_from_code` | text | NULL | | "sửa từ HD000123" |

Index: (`customer_id`, `txn_time`), (`shift_id`), (`device_id`, `device_seq`), (`sold_by`, `txn_time`).

### 6.7 `invoice_lines`
Khối DÒNG + (tài liệu 12 §1.3)
| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `base_price` | price | NN | giá bảng giá lúc bán |
| `unit_price` | price | NN | giá bán thực tế |
| `line_amount` | money | NN | làm tròn(unit_price × qty) |
| `line_discount` | money | NN | |
| `line_discount_ratio` | ratio | NULL | |
| `allocated_doc_discount` | money | NN | |
| `net_amount` | money | NN | |
| `vat_rate` | ratio | NN DEFAULT 0 | |
| `pre_tax_amount`, `vat_amount`, `gross_amount` | money | NN | CHECK pre_tax + vat = gross |
| `net_unit_price` | ucost | NN | gross ÷ qty |
| `points_earned` | pts | NN DEFAULT 0 | |
| `promotion_id` | uuid | NULL | khuyến mại giảm giá dòng / dòng tặng (Gói 2, CR-020) |
| `warranty_months` | integer | NULL | GĐ3 |
| `lot_id` | uuid | NULL | GĐ2 |
| `unit_cost` | ucost | NN DEFAULT 0 | ⚙ giá vốn đơn vị cơ bản |
| `cost_amount` | val4 | NN DEFAULT 0 | ⚙ |
| `qty_returned` | qty | NN DEFAULT 0 | ⚙ lũy kế đã trả (đơn vị dòng) |
| `refunded_gross`, `refunded_pre_tax`, `refunded_vat` | money | NN DEFAULT 0 | ⚙ lũy kế đã hoàn — cho lần trả cuối dồn số dư |
| `refunded_points` | pts | NN DEFAULT 0 | ⚙ |

CHECK `line_amount ≥ 0`, `qty > 0`, `qty_returned ≤ qty`.

### 6.8 `invoice_line_components` — thành phần combo đóng băng (dùng GĐ2)
`id uuid PK` · `invoice_line_id uuid NN` · `component_product_id uuid NN` · `qty_per_combo qty NN` · `qty_base qty NN` · `allocated_amount money NN` · `unit_cost ucost NN DEFAULT 0` ⚙ · `qty_returned qty NN DEFAULT 0` ⚙. UNIQUE (`invoice_line_id`, `component_product_id`).

### 6.9 `invoice_surcharges`
`id uuid PK` · `invoice_id uuid NN` · `surcharge_type_id uuid NN` · `amount money NN` · `refundable boolean NN`.

### 6.10 `invoice_payments`
`id uuid PK` · `invoice_id uuid NN` · `method text NN CHECK IN ('CASH','BANK_TRANSFER','CARD','WALLET','QR','POINTS','VOUCHER','COUPON','DEPOSIT')` (DEPOSIT = trừ cọc phiếu đặt, migration 0013) · `amount money NN CHECK > 0` · `fund_id uuid NULL` (NULL cho POINTS/VOUCHER/COUPON) · `bank_ref text NULL` (VOUCHER: mã voucher) · `cash_voucher_id uuid NULL` ⚙ · `voucher_id uuid NULL → vouchers` (migration 0012, CR-020 — VOUCHER không qua quỹ, không có phiếu thu).

### 6.10a `orders` — phiếu đặt hàng khách (DH) — Gói 5, migration 0013, CR-023
Khối CT rút gọn (`code`, `branch_id`, `status` IN ('OPEN','COMPLETED','CANCELLED'), `txn_time`, `client_uuid`, `version`, `cancelled_at`, `cancel_reason`) ·
`warehouse_id` · `customer_id NULL` · `sold_by` · `price_book_id` · `sale_channel_id` · `expected_at` · `receiver_name`, `receiver_phone`, `delivery_address` ·
`total_goods`, `line_discount_total`, `discount`, `discount_ratio`, `total` (= khách cần trả, tính như hóa đơn) · `deposit money NN DEFAULT 0` ·
`deposit_method`, `deposit_fund_id` · `deposit_used money NN DEFAULT 0` ⚙ (hóa đơn ghi / hủy cập nhật có điều kiện; CHECK ≤ `deposit`) · `completed_at`.
CHECK `deposit = 0 OR customer_id IS NOT NULL` (khách lẻ không cọc — QĐ-13). Sổ: chỉ `cash_vouchers` (phiếu thu cọc, loại `ORDER_DEPOSIT`); hủy → phiếu đảo.
`invoices.order_id → orders` (FK thêm ở 0013).

### 6.10b `order_lines`
`id` · `order_id` · `line_no` · `product_id` · `qty qty NN > 0` · `unit_price` (giá đã chốt — hóa đơn từ phiếu đặt giữ giá này không cần quyền sửa giá) · `line_amount` ·
`line_discount`, `line_discount_ratio` · `promotion_id` · `delivered_qty qty NN DEFAULT 0` ⚙ (Σ SL hóa đơn chưa hủy cùng hàng) · `note`. UNIQUE (`order_id`, `product_id`).

### 6.11 `sales_returns` — trả hàng (TH)
Khối CT (status IN ('PROCESSING','COMPLETED','CANCELLED')) + `warehouse_id uuid NN` · `invoice_id uuid NULL` (NULL = trả nhanh) · `type text NN CHECK IN ('BY_INVOICE','QUICK','EXCHANGE','DELIVERY_RETURN')` · `customer_id uuid NULL` · `received_by uuid NULL` · `shift_id uuid NULL` · `total_return money NN` (Σ refund_gross) · `return_fee money NN DEFAULT 0` · `discount money NN DEFAULT 0` · `surcharge_refund money NN DEFAULT 0` · `refund_amount money NN` (tiền trả khách) · `debt_change money NN DEFAULT 0` · `exchange_invoice_id uuid NULL → invoices` · `tax_mode text NN` (kế thừa hóa đơn gốc) · `e_invoice_adjust_status text NN DEFAULT 'NONE'`. CHECK `customer_id IS NOT NULL OR debt_change = 0`.

### 6.12 `sales_return_lines`
Khối DÒNG + `invoice_line_id uuid NULL` · `unit_price price NN` · `refund_gross money NN` · `refund_pre_tax money NN` · `refund_vat money NN` · `vat_rate ratio NN` · `is_final_for_line boolean NN DEFAULT false` · `points_deducted pts NN DEFAULT 0` · `lot_id uuid NULL` · `unit_cost ucost NN DEFAULT 0` ⚙. CHECK refund_pre_tax + refund_vat = refund_gross.

### 6.13 `sales_return_line_components` (GĐ2)
`id` · `sales_return_line_id` · `invoice_line_component_id uuid NN` · `component_product_id` · `qty_base qty NN` · `refund_amount money NN` · `unit_cost ucost NN` ⚙.

### 6.14 `sales_return_surcharges`
`id` · `sales_return_id` · `surcharge_type_id` · `amount money NN`.

---

## 7. Module `inventory` (tài liệu 03) — Chủ: inventory

### 7.1 `stocktakes` — kiểm kho (KK)
Khối CT (status IN ('DRAFT','COMPLETED','CANCELLED')) + `warehouse_id uuid NN` · `balanced_at timestamptz NULL` · `counted_by uuid NULL` · `count_all boolean NN DEFAULT false` · `merged_from uuid[] NULL` · `total_actual qty` · `total_increase qty` · `total_decrease qty` · `total_diff_value val4` ⚙ · `is_opening boolean NN DEFAULT false` (kiểm kho đầu kỳ — CR-010) · `draft_rev integer NN DEFAULT 0` (lần sửa phiếu tạm, khóa lạc quan khi hoàn thành — CR-010). Index (`warehouse_id`, `status`).

### 7.2 `stocktake_lines`
`id uuid PK` · `stocktake_id uuid NN` · `line_no integer NN` · `product_id uuid NN` (đơn vị cơ bản) · `lot_id uuid NULL` · `snapshot_system_qty qty NN` (tồn lúc đếm) · `counted_at timestamptz NULL` · `counted_by uuid NULL` · `actual_qty qty NULL` (NULL = chưa đếm) · `diff_qty qty NN DEFAULT 0` (= actual − snapshot) · `current_qty_at_balance qty NULL` · `has_interleaved_docs boolean NN DEFAULT false` · `unit_cost ucost NN DEFAULT 0` ⚙ · `diff_value val4 NN DEFAULT 0` ⚙ (có dấu: thừa +, thiếu −) · `opening_unit_cost numeric(18,6) NULL CHECK ≥ 0` (giá vốn nhập tay theo đơn vị cơ bản, chỉ phiếu đầu kỳ — CR-010). UNIQUE NULLS NOT DISTINCT (`stocktake_id`, `product_id`, `lot_id`). Bất biến 12: `diff_qty` / `diff_value` của phiếu đã cân bằng = Σ sổ kho của dòng; tổng đầu phiếu = Σ dòng (tương tự `disposal_lines`, `internal_issue_lines`).

### 7.3 `disposal_reasons`
Khối DM · `name text NN UNIQUE` · `system_code text NULL UNIQUE` ('EXPIRED','BROKEN','DEFECT','LOST','TRANSFER_SHORTAGE','OTHER').

### 7.4 `disposals` — xuất hủy (XH)
Khối CT (DRAFT/COMPLETED/CANCELLED) + `warehouse_id uuid NN` · `reason_id uuid NN` · `disposed_by uuid NULL` · `total_value val4 NN DEFAULT 0` ⚙.

### 7.5 `disposal_lines`
Khối DÒNG + `lot_id uuid NULL` · `unit_cost ucost NN DEFAULT 0` ⚙ · `value val4 NN DEFAULT 0` ⚙.

### 7.6 `internal_issue_types`
Khối DM · `name text NN UNIQUE`.

### 7.7 `internal_issues` — xuất dùng nội bộ (XD)
Khối CT + `warehouse_id uuid NN` · `issue_type_id uuid NN` · `issued_by uuid NULL` · `receiver_user_id uuid NULL` · `total_value val4 NN DEFAULT 0` ⚙.

### 7.8 `internal_issue_lines`
Khối DÒNG + `lot_id uuid NULL` · `unit_cost ucost` ⚙ · `value val4` ⚙.

### 7.9 `transfers` — chuyển hàng (CH)
Khối CT (`branch_id` = chi nhánh chuyển; status IN ('DRAFT','IN_TRANSIT','RECEIVED','CANCELLED')) +
`from_warehouse_id uuid NN` · `to_branch_id uuid NN` · `to_warehouse_id uuid NN` · `sent_at timestamptz NULL` · `received_at timestamptz NULL` · `sent_by`, `received_by uuid NULL` · `note_receive text NULL` · `has_discrepancy boolean NN DEFAULT false` · `price_locked_mismatch boolean NN DEFAULT false` ⚙ · `price_mismatch_amount val4 NULL` ⚙ · `total_qty qty` · `total_value val4` ⚙. CHECK `from_warehouse_id <> to_warehouse_id`; CHECK `received_at IS NULL OR received_at ≥ sent_at`. Index (`to_branch_id`, `status`).
- `txn_time` = lúc gửi; dòng sổ nhận mang `txn_time` = `received_at`. Sổ: gửi = `doc_type` `CH` (OUT kho chuyển), nhận = `doc_type` `CHN`
  cùng `doc_id` + mã (IN_PRICED kho nhận, giá trị = giá trị đã gửi) — CR-011. Hủy chỉ khi `IN_TRANSIT`.

### 7.10 `transfer_lines`
Khối DÒNG + `lot_id uuid NULL` · `transfer_price ucost NN DEFAULT 0` ⚙ (giá vốn CN chuyển lúc gửi) · `value val4 NN DEFAULT 0` ⚙.

### 7.11 `transfer_discrepancies` — Báo lệch (QĐ-04)
`id uuid PK` · `transfer_id uuid NN` · `reported_by uuid NN` · `reported_at timestamptz NN` · `note text NN CHECK length > 0` · `images text[] NULL` · `status text NN DEFAULT 'OPEN' CHECK IN ('OPEN','RESOLVED')` · `resolved_by uuid NULL` · `resolved_at timestamptz NULL` · `resolution_note text NULL` · `related_doc_type text NULL` · `related_doc_id uuid NULL`. UNIQUE (`transfer_id`) WHERE status='OPEN'.

### 7.12 `negative_stock_alerts` — Cảnh báo bán âm kho (QĐ-03, lát 3)
`id uuid PK` · `code text NN UNIQUE` · `invoice_id uuid NN` · `invoice_line_id uuid NN` · `branch_id`, `warehouse_id`, `product_id uuid NN` · `qty_sold qty NN` · `onhand_before qty NN` · `onhand_after qty NN` · `sold_at timestamptz NN` · `synced_at timestamptz NN` · `cashier_id uuid NN` · `device_id uuid NULL` · `status text NN DEFAULT 'NEW' CHECK IN ('NEW','RECOVERED','RESOLVED')` · `resolved_by`, `resolved_at`, `resolution_note` · `related_doc_type`, `related_doc_id` · `created_at`. UNIQUE (`invoice_line_id`). Index (`branch_id`, `status`), (`warehouse_id`, `product_id`) WHERE status='NEW'.

---

## 8. Module `sync` (tài liệu 12 §6) — Chủ: sync

### 8.1 `sync_sessions`
`id uuid PK` · `device_id uuid NN` · `branch_id uuid NN` · `lower_txid xid8 NN` · `upper_txid xid8 NN` (= xmin chốt đầu phiên) · `started_at` · `finished_at timestamptz NULL`.

### 8.2 `device_sync_cursors`
`device_id uuid NN` · `entity text NN` · `last_txid xid8 NN` · `updated_at`. PK (`device_id`, `entity`).

### 8.3 `offline_invoice_issues` — "Hóa đơn offline lỗi / cần xem"
`id uuid PK` · `device_id uuid NN` · `branch_id uuid NN` · `client_uuid uuid NN` · `invoice_id uuid NULL` (NULL khi lỗi chưa ghi sổ) · `kind text NN CHECK IN ('ERROR','REVIEW','CLOCK_SUSPECT','CUSTOMER_MERGED')` · `reasons text[] NN` (mã lý do: PRICE_DIFF, PROMO_EXPIRED, DISCOUNT_OVER_LIMIT, PRODUCT_INACTIVE, FORMULA_DIFF, CONVERSION_DIFF, TAX_DIFF, TOTAL_MISMATCH, WALKIN_DEBT…) · `payload jsonb NULL` (nguyên văn gửi lên khi ERROR) · `status text NN DEFAULT 'OPEN' CHECK IN ('OPEN','RESOLVED')` · `resolved_by`, `resolved_at`, `note` · `created_at`. Index (`branch_id`, `kind`, `status`).

---

## 9. Gói `posting-engine` — sổ, số dư, tổng hợp, hàng đợi — Chủ: posting-engine

### 9.1 `stock_movements` — sổ kho (tài liệu 00 §5, 12 §1.4, §5.2) — chỉ chèn; chỉ cột ⚙ được UPDATE
| Cột | Kiểu | Null | Mặc định | Ghi chú |
|---|---|---|---|---|
| `id` | uuid | NN | | PK |
| `seq` | bigint | NN | IDENTITY | UNIQUE; thứ tự trong cùng `txn_time` |
| `branch_id`, `warehouse_id` | uuid | NN | | |
| `product_id` | uuid | NN | | **đơn vị cơ bản** |
| `lot_id` | uuid | NULL | | GĐ2 — NULL = "Chưa có lô" |
| `serial_id` | uuid | NULL | | GĐ2 |
| `doc_type` | text | NN | | mã `DocType` |
| `doc_id` | uuid | NN | | |
| `doc_line_id` | uuid | NULL | | |
| `doc_code` | text | NN | | |
| `doc_version` | integer | NN | 1 | phiên bản phiếu nhập (mở phiếu) |
| `txn_time` | timestamptz | NN | | dòng đảo: thời điểm hủy |
| `posted_at` | timestamptz | NN | now() | |
| `step_kind` | text | NN | | IN ('OUT','IN_PRICED','IN_AT_CURRENT','SUPPLIER_RETURN','SAME_BRANCH_MOVE') — `SAME_BRANCH_MOVE`: chuyển kho cùng chi nhánh, không gọi `applyStockStep` |
| `qty_change` | qty | NN | | ± — sự kiện, không sửa; CHECK ≠ 0 |
| `step_value` | val4 | NULL | | v đầu vào (IN_PRICED, SUPPLIER_RETURN) ⚙ (dòng nhập lại trả hàng / đảo theo dòng gốc) |
| `unit_cost` | ucost | NN | | ⚙ |
| `value_change` | val4 | NN | | ⚙ |
| `cost_adjustment` | val4 | NN | 0 | ⚙ |
| `onhand_after` | qty | NN | | ⚙ tồn (hàng × kho) sau dòng |
| `branch_qty_after`, `branch_value_after` | qty / val4 | NN | | ⚙ trạng thái chi nhánh sau dòng |
| `cost_after` | ucost | NN | | ⚙ last_cost sau dòng |
| `reverses_movement_id` | uuid | NULL | | → stock_movements; UNIQUE WHERE NOT NULL (mỗi dòng chỉ bị đảo 1 lần) |
| `source_movement_id` | uuid | NULL | | dòng sổ gốc mà giá trị phụ thuộc (trả hàng → dòng bán gốc; nhận chuyển → dòng gửi) — cho bộ tính lại |
| `partner_type`, `partner_id` | text / uuid | NULL | | hiển thị thẻ kho |

Index: (`product_id`, `warehouse_id`, `txn_time`, `seq`) — thẻ kho; (`product_id`, `branch_id`, `txn_time`, `seq`) — bộ tính lại; (`doc_type`, `doc_id`) — hủy; (`branch_id`, `txn_time`) — báo cáo.

### 9.2 `stock_balances` ⇣ — tồn (hàng × kho)
`product_id uuid NN` · `warehouse_id uuid NN` · `branch_id uuid NN` · `on_hand qty NN DEFAULT 0` · `reserved qty NN DEFAULT 0` (GĐ2) · `on_order qty NN DEFAULT 0` (GĐ2) · `updated_at` · `txid xid8 NN`. PK (`product_id`, `warehouse_id`). Index (`branch_id`, `warehouse_id`, `product_id`) — thứ tự khóa 12 §3.1; (`branch_id`, `txid`). **Không** CHECK on_hand ≥ 0 (QĐ-03).

### 9.3 `branch_costs` — giá vốn (hàng × chi nhánh)
`product_id uuid NN` · `branch_id uuid NN` · `on_hand_total qty NN DEFAULT 0` · `stock_value val4 NN DEFAULT 0` · `avg_cost ucost NN DEFAULT 0` (= last_cost) · `last_purchase_price price NULL` · `is_recalculating boolean NN DEFAULT false` · `updated_at`. PK (`branch_id`, `product_id`). CHECK `on_hand_total <> 0 OR stock_value = 0`.

### 9.4 `lot_balances` (GĐ2)
`product_id` · `warehouse_id` · `lot_id uuid NULL` (NULL = "Chưa có lô") · `on_hand qty NN DEFAULT 0` · `updated_at`. UNIQUE NULLS NOT DISTINCT (`product_id`, `warehouse_id`, `lot_id`).

### 9.5 `partner_ledger` — sổ công nợ — chỉ chèn
`id uuid PK` · `seq bigint IDENTITY UNIQUE` · `partner_type text NN CHECK IN ('CUSTOMER','SUPPLIER','DELIVERY')` · `partner_id uuid NN` · `branch_id uuid NN` · `doc_type text NN` · `doc_id uuid NN` · `doc_code text NN` · `txn_time timestamptz NN` · `amount_change money NN CHECK ≠ 0` (+ = đối tác nợ thêm theo quy ước 00 §7) · `balance_after money NN` · `reverses_entry_id uuid NULL UNIQUE` · `posted_at`. Index (`partner_type`, `partner_id`, `txn_time`, `seq`); (`doc_type`, `doc_id`).

### 9.6 `debt_allocations` — phân bổ công nợ (tài liệu 06)
`id uuid PK` · `partner_type` · `partner_id` · `branch_id` · `credit_doc_type text NN` · `credit_doc_id uuid NN` · `debit_doc_type text NN` · `debit_doc_id uuid NN` · `amount money NN CHECK > 0` · `created_at` · `reversed_at timestamptz NULL` · `reversed_by_doc_type text NULL` · `reversed_by_doc_id uuid NULL`. Index (`debit_doc_type`, `debit_doc_id`) WHERE reversed_at IS NULL; (`credit_doc_type`, `credit_doc_id`) WHERE reversed_at IS NULL; (`partner_type`, `partner_id`).

### 9.7 `open_debt_items` — khoản nợ / khoản có còn mở (bộ đệm cho phân bổ, tuổi nợ)
`partner_type` · `partner_id` · `branch_id` · `doc_type text NN` · `doc_id uuid NN` · `doc_code text NN` · `doc_time timestamptz NN` · `side text NN CHECK IN ('DEBIT','CREDIT')` · `original_amount money NN CHECK > 0` · `remaining money NN CHECK ≥ 0` · `updated_at`. PK (`doc_type`, `doc_id`, `side`). Index (`partner_type`, `partner_id`, `side`, `doc_time`) WHERE remaining > 0.
- Thêm so với đặc tả (tối ưu): `PartnerQuery.openDocuments` và phân bổ "cũ nhất trước" đọc bảng này thay vì cộng `debt_allocations` mỗi lần. Bất biến 4 kiểm Σ remaining.

### 9.8 `customer_stats` ⇣ / `supplier_stats`
`customer_stats`: `customer_id uuid PK` · `branch_id uuid NN` · `debt money NN DEFAULT 0` · `unallocated_credit money NN DEFAULT 0` · `total_invoiced money NN DEFAULT 0` · `total_net money NN DEFAULT 0` · `invoice_count integer NN DEFAULT 0` (3 cột này = Σ `customer_sale_entries`, mục 9.20) · `points pts NN DEFAULT 0` · `total_points pts NN DEFAULT 0` · `last_purchase_at timestamptz NULL` · `oldest_open_debt_at timestamptz NULL` · `updated_at` · `txid xid8 NN` (đệm nợ/điểm xuống máy bán).
`supplier_stats`: `supplier_id uuid PK` · `branch_id` · `debt` · `unallocated_credit` · `total_purchased money` · `total_returned money` · `updated_at`.
- Dòng tạo cùng lúc tạo hồ sơ đối tác (posting-engine cung cấp `ensurePartnerStats` cho partners gọi trong cùng giao dịch) — hoặc tạo-thiếu-trước-khi-khóa (12 §3.1).

### 9.9 `cash_vouchers` — sổ quỹ (phiếu thu/chi, cả tự động lẫn tay) — chỉ chèn; chỉ `status`, `cancelled_*` được UPDATE
| Cột | Kiểu | Null | Ghi chú |
|---|---|---|---|
| `id` | uuid | NN | PK |
| `seq` | bigint IDENTITY | NN | UNIQUE |
| `code` | text | NN | UNIQUE — phiếu tay = `cash_docs.code`; phiếu tự động `PT`/`PC` + seq |
| `direction` | text | NN | IN ('IN','OUT') |
| `fund_id`, `branch_id` | uuid | NN | |
| `voucher_type_id` | uuid | NN | |
| `method` | text | NN | |
| `amount` | money | NN | CHECK > 0 |
| `txn_time` | timestamptz | NN | |
| `business_date` | date | NN | = businessDate(txn_time) |
| `partner_type`, `partner_id`, `payer_payee_name` | | NULL | |
| `business_result` | boolean | NN | |
| `status` | text | NN | IN ('COMPLETED','CANCELLED') |
| `source_doc_type`, `source_doc_id`, `source_doc_code` | text/uuid/text | NN | chứng từ sinh ra phiếu (HD, PN, PT tay…) |
| `linked_voucher_id` | uuid | NULL | cặp chuyển quỹ |
| `reverses_voucher_id` | uuid | NULL | UNIQUE WHERE NOT NULL — phiếu đảo khi hủy (mang ngày hủy) |
| `shift_id` | uuid | NULL | ca chứa phiếu (phiếu đảo → ca của người hủy) |
| `created_by` | uuid | NN | |
| `cancelled_by`, `cancelled_at` | | NULL | |
| `note` | text | NULL | |

Index (`fund_id`, `branch_id`, `txn_time`); (`source_doc_type`, `source_doc_id`); (`shift_id`).

### 9.10 `fund_daily` — số dư quỹ theo ngày (12 §7)
`fund_id uuid NN` · `branch_id uuid NN` · `business_date date NN` · `total_in money NN DEFAULT 0` · `total_out money NN DEFAULT 0`. PK (`fund_id`, `branch_id`, `business_date`).

### 9.11 `point_ledger` (dùng từ Gói 3 — CR-021)
`id uuid PK` · `seq bigint IDENTITY` · `customer_id uuid NN` · `branch_id` · `doc_type`, `doc_id`, `doc_line_id` · `txn_time` · `points_change pts NN` · `balance_after pts NN` · `reason text NN` · `reverses_entry_id uuid NULL UNIQUE`.

### 9.12 `daily_product_stats` — tổng hợp (ngày × chi nhánh × hàng cơ bản)
`business_date date NN` · `branch_id uuid NN` · `product_id uuid NN` · cột số (đều `NN DEFAULT 0`):
`qty_sold qty` · `goods_amount money` (Σ line_amount) · `discount_amount money` · `revenue_pre_tax money` · `vat_amount money` · `gross_amount money` · `cogs val4` · `qty_returned qty` · `return_pre_tax money` · `return_vat money` · `return_cogs val4` · `cost_adjustment val4` · `qty_in qty` · `value_in val4` · `qty_out qty` · `value_out val4` · `disposal_value val4` · `internal_issue_value val4` · `stocktake_gain_value val4` · `stocktake_loss_value val4`. PK (`business_date`, `branch_id`, `product_id`).
- Dòng đảo khi hủy cộng âm vào ngày hủy. Số lượng/giá trị của dòng đảo đi vào **đúng cột của loại gốc** (đảo bán → `qty_sold` âm) để doanh thu ngày hủy giảm đúng.

### 9.13 `daily_branch_metrics` — tổng hợp (ngày × chi nhánh × chỉ số × phương thức)
`business_date date NN` · `branch_id uuid NN` · `metric text NN` (mã `DailyMetric` trong contracts: INVOICE_COUNT, REVENUE_PRE_TAX, DISCOUNT, SURCHARGE, RETURN_COUNT, RETURN_VALUE, PAYMENT, DEBT_INCREASE, CANCELLED_COUNT…) · `method text NN DEFAULT ''` · `amount numeric(20,4) NN DEFAULT 0`. PK (4 cột).

### 9.14 `outbox_events`
`id bigint IDENTITY PK` · `event_type text NN` · `payload jsonb NN` · `dedupe_key text NULL UNIQUE` · `created_at` · `available_at timestamptz NN DEFAULT now()` · `attempts integer NN DEFAULT 0` · `last_error text NULL` · `sent_at timestamptz NULL`. Index (`available_at`) WHERE sent_at IS NULL.

### 9.15 `processed_client_events` (12 §2.3)
`client_uuid uuid PK` · `device_id uuid NULL` · `device_seq bigint NULL` · `actor_id uuid NN` · `command text NN` (POST/CANCEL/REPLACE/TIME_CHANGE — CR-014) · `doc_type text NN` · `doc_id uuid NULL` · `status text NN CHECK IN ('IN_PROGRESS','DONE','FAILED')` · `response jsonb NULL` · `request_hash text NN` (gửi lại cùng uuid nhưng nội dung khác → 409) · `body_hash text NULL` (CR-044, migration 0024: băm thân lệnh HTTP gốc — hóa đơn so khi gửi lại cùng khóa → 409 `IDEMPOTENCY_KEY_REUSED`; NULL = bản cũ, không so) · `created_at` · `processed_at timestamptz NULL`.

### 9.16 `cost_recalc_queue` (12 §5.2 — worker ở S18)
`id uuid PK` · `product_id uuid NN` · `branch_id uuid NN` · `from_time timestamptz NN` · `reason text NN` · `created_at` · `claimed_at timestamptz NULL` · `claimed_by text NULL`. UNIQUE (`product_id`, `branch_id`) WHERE claimed_at IS NULL. `reason`: `OFFLINE_BACKDATED` (hóa đơn offline muộn > 500 dòng), `TIME_CHANGE` (đổi giờ chứng từ > 500 dòng), `TRANSFER_PROPAGATION` (giá chuyển đổi → chi nhánh nhận). Có yêu cầu ⇒ `branch_costs.is_recalculating = true`; worker (S18) xử lý xong và không còn yêu cầu khác của cặp → `false`.

### 9.16b `invariant_runs` — kết quả kiểm bất biến trên dữ liệu thật (CR-014, S18 — migration 0007)
`id uuid PK` · `started_at timestamptz NN DEFAULT now()` · `finished_at timestamptz NULL` · `trigger text NN CHECK IN ('NIGHTLY','MANUAL')` · `replay_sample integer NULL` (bất biến 9 chạy trên mẫu bao nhiêu cặp hàng × chi nhánh; NULL = toàn bộ) · `status text NN CHECK IN ('RUNNING','OK','PROBLEMS','FAILED')` · `problem_count integer NN DEFAULT 0` · `problems jsonb NN DEFAULT '[]'` (tối đa 200 sai lệch đầu) · `error text NULL` · `started_by uuid NULL FK users`. Hằng đêm 02:00 (giờ VN) + Chủ cửa hàng bấm chạy. Chỉ báo, không tự sửa.

### 9.17 `sync_tombstones` (ghi bằng trigger — 12 §6.5)
`id bigint IDENTITY PK` · `entity text NN` (tên bảng) · `entity_key jsonb NN` (khóa chính của dòng bị xóa) · `branch_id uuid NULL` · `txid xid8 NN DEFAULT pg_current_xact_id()` · `deleted_at timestamptz NN DEFAULT now()`. Index (`txid`, `id`).

---

### 9.18 `posted_documents` — sổ đăng ký chứng từ đã ghi sổ (CR-001, S04)
`doc_type` text, `doc_id` uuid (PK cùng doc_type), `code` text (UNIQUE cùng doc_type), `version` int ≥ 1, `branch_id` FK, `txn_time`, `status` (`POSTED`/`CANCELLED`), `source`, `client_uuid`, `created_by` FK users, `posted_at`, `cancelled_at`/`cancelled_by`/`cancel_reason` (có ⇔ `CANCELLED`), `replaces_doc_id`, `replaced_by_doc_id`. Dòng này là "dòng đầu chứng từ" bộ ghi sổ khóa đầu tiên khi hủy/sửa (12 §3.1 bước 0). Bảng chứng từ của module vẫn giữ trạng thái riêng (handler cập nhật qua `onCancelled`).

### 9.19 `posted_doc_metrics` — chỉ số tổng hợp ngày theo từng chứng từ — chỉ chèn (CR-001, S04)
`id` bigint, `doc_type`, `doc_id`, `branch_id`, `business_date`, `target` (`BRANCH` → `daily_branch_metrics`; `PRODUCT` → cột handler khai của `daily_product_stats`, khi đó `product_id` NN), `metric`, `method` (''), `product_id`, `amount` numeric(20,4) (hỗn hợp: số đếm / tiền / giá trị — như `daily_branch_metrics.amount`), `reverses_id` UNIQUE (dòng đảo khi hủy). Dùng để hủy chứng từ đảo đúng số đã cộng và để kiểm bất biến 7.

### 9.20 `customer_sale_entries` — chỉ số mua của khách theo từng chứng từ — chỉ chèn (CR-008, S11)
`id uuid PK` · `seq bigint IDENTITY` · `customer_id uuid NN → customers` · `branch_id uuid NN → branches` · `doc_type text NN` · `doc_id uuid NN` · `txn_time timestamptz NN` · `invoiced money NN` (tổng bán) · `net money NN` (tổng bán trừ trả hàng — trả hàng ghi âm ở S13) · `invoice_count integer NN` (+1 / −1 khi hủy) · `reverses_entry_id uuid NULL UNIQUE` (dòng đảo khi hủy). Index (`customer_id`), (`doc_type`, `doc_id`). Bộ ghi sổ cộng vào `customer_stats.total_invoiced / total_net / invoice_count`, đặt `last_purchase_at` = giờ dòng gốc mới nhất chưa đảo; bất biến 4b: `customer_stats` = Σ bảng này. Dòng gốc (không phải đảo, `invoice_count` > 0) phát sự kiện `customer.purchase_recorded`.

### 9.21 `line_return_entries` — lũy kế "đã trả" theo dòng chứng từ gốc — chỉ chèn (CR-009, S13)
`id uuid PK` · `seq bigint IDENTITY` · `doc_type text NN` (TH / THN) · `doc_id uuid NN` · `target_table text NN CHECK IN ('invoice_lines','invoice_line_components','purchase_receipt_lines')` · `target_line_id uuid NN` · `qty qty NN` (đơn vị của dòng gốc; thành phần combo: đơn vị cơ bản) · `gross`, `pre_tax`, `vat` `money NN DEFAULT 0` · `points pts NN DEFAULT 0` · `txn_time timestamptz NN` · `reverses_entry_id uuid NULL UNIQUE`. Index (`target_table`, `target_line_id`), (`doc_type`, `doc_id`). Bộ ghi sổ cộng vào cột ⚙ `qty_returned` / `refunded_*` của dòng gốc; bất biến 11: cột = Σ bảng này.

## 10. Bảng để GĐ2 / GĐ3 (chưa thiết kế đầy đủ)

| Nhóm | Bảng dự kiến | Cột GĐ1 đã chừa sẵn |
|---|---|---|
| Đặt hàng khách / nhập (C6) | orders, order_lines, purchase_orders, purchase_order_lines | `invoices.order_id`, `purchase_receipts.purchase_order_id`, `stock_balances.reserved/on_order` |
| Lô–HSD, serial (B6) | `*_line_lots`, `*_line_serials` (nhiều lô / serial trên 1 dòng) | `product_lots`, `lot_balances`, `product_serials`; `lot_id`, `serial_id` trên sổ kho; `lot_id` trên các dòng |
| Combo, sản xuất (B7) | productions, production_lines | `product_formulas`, `invoice_line_components`, `sales_return_line_components` |
| Khuyến mại, voucher, coupon, điểm (F) | promotions…, voucher_campaigns, vouchers, coupon_campaigns, coupons, loyalty_settings | `invoice_lines.promotion_id`, `points_*`, `point_ledger`, phương thức POINTS/VOUCHER/COUPON |
| QR tự xác nhận (E2) | qr_requests, bank_transactions | `cash_funds.qr_notify_registered` |
| HĐĐT (I1) | einvoice_accounts, einvoice_documents | `invoices.e_invoice_status`, `sales_returns.e_invoice_adjust_status` |
| Giao hàng (C7), bảo hành (B8), nhân viên (G1), webhook (I3) | GĐ3 | `partner_type` 'DELIVERY' |

---

### 10.x Khuyến mại + voucher (migration 0012, CR-020)

**`promotions`** (đồng bộ xuống máy bán: `txid` + `bump_sync_txid`): `id` · `code text UNIQUE` (KM000001) · `name` · `kind` (`INVOICE_DISCOUNT` /
`INVOICE_GIFT` / `PRODUCT_DISCOUNT` / `BUY_GET`, không đổi sau khi tạo) · `status` (`ACTIVE` / `INACTIVE`) · `start_at`, `end_at timestamptz NULL` ·
`branch_ids uuid[] NULL`, `customer_group_ids uuid[] NULL` (NULL = tất cả) · `rules jsonb` (`tiers` / `items` / `buyGet` — kiểu `PromotionRules`
ở domain-core) · `note` · `created_by`, `updated_by`, `created_at`, `updated_at`.

**`voucher_campaigns`**: `code UNIQUE` (VC000001) · `name` · `value money > 0` · `min_invoice_total money ≥ 0` · `start_at`, `end_at`, `branch_ids` ·
`status` · `note`.

**`vouchers`**: `campaign_id → voucher_campaigns` · `code text UNIQUE` · `status` (`ISSUED` / `USED` / `CANCELLED`) · `used_invoice_id → invoices`,
`used_at` (CHECK: `USED` ⇔ có hóa đơn). Ghi hóa đơn: `UPDATE … SET USED WHERE status = 'ISSUED'` (0 dòng → `VOUCHER_INVALID`); hủy / sửa hóa đơn → trả về `ISSUED`.

### 10.y Thuế & Kế toán, hóa đơn điện tử (migration 0019, CR-037)

Không phải bảng sổ (không do posting-engine ghi). Module `accounting` ghi; đọc số liệu sổ / tổng hợp ngày qua `TaxBooksQuery` của `reports`.

**`tax_profiles`** (PK `branch_id` — mỗi chi nhánh = 1 địa điểm kinh doanh): `taxpayer_type` (`HOUSEHOLD` / `ENTERPRISE`) · `hkd_method`
(`RATE` / `PROFIT`) · `taxpayer_name`, `tax_code`, `address`, `phone`, `email`, `bank_account`, `tax_office` · `default_group` (ngành mặc định:
`GOODS` / `SERVICE` / `RENTAL` / `PRODUCTION` / `OTHER`) · `updated_at`, `updated_by`.

**`tax_category_groups`** (PK `category_id`): `group_code` — ngành tính thuế theo nhóm hàng; nhóm con không gán → theo nhóm cha → `default_group`.

**`tax_declarations`**: `code UNIQUE` (TK000001, sequence `tax_declaration_code_seq`) · `branch_id` · `form` (`HKD_QUARTER` 01/CNKD /
`HKD_YEAR` 01/TKN-CNKD) · `period_year`, `period_quarter` (CHECK: quý ⇔ có quý) · `revision` (0 = lần đầu, > 0 = bổ sung; UNIQUE theo
chi nhánh + mẫu + kỳ + lần) · `status` (`DRAFT` / `SUBMITTED`, CHECK ⇔ `submitted_at`) · `revenue`, `vat_amount`, `pit_amount money` ·
`data jsonb` (chụp số liệu lúc lập) · `note`.

**`einvoice_accounts`**: `name` · `provider` (`SANDBOX` / `VIETTEL` / `VNPT` / `MISA` / `BKAV` / `OTHER` — GĐ1 chỉ `SANDBOX` chạy) · `tax_code` ·
`template_code`, `series` (ký hiệu TT78, vd. `1C26TAA`) · `config jsonb` (thông tin đăng nhập — không trả ra API) · `branch_ids uuid[] NULL` (NULL = mọi
chi nhánh) · `auto_issue` · `status`.

**`einvoice_documents`** (1 dòng / hóa đơn, `invoice_id UNIQUE`): `branch_id`, `account_id` · `status` (`PENDING` / `ISSUED` / `ERROR`, CHECK `ISSUED` ⇔
`issued_at`) · `buyer`, `payload jsonb` (chụp lúc yêu cầu) · `total`, `vat_total` · `provider_ref`, `template_code`, `series`, `invoice_no`,
`lookup_code` · `error_message`, `attempts`, `next_attempt_at`, `claimed_until` (gửi lại có giới hạn, nhận việc bằng `claimed_until`).
Yêu cầu phát hành: `UPDATE invoices SET e_invoice_status = 'PROCESSING' WHERE e_invoice_status IN ('NONE','DRAFT','ERROR')` + chèn dòng `PENDING`
trong 1 giao dịch; gọi nhà cung cấp **ngoài** giao dịch. `ISSUED` → hóa đơn không hủy / sửa được (QĐ-11).
### 10.z Nhân viên (migration 0020, CR-038 — NV1)

Bảng danh mục / nghiệp vụ của module `hr`, **không** phải bảng sổ (không đồng bộ xuống máy bán).
**`employees`**: `code` NV000001 UNIQUE · `attendance_code` (UNIQUE khi chưa xóa) · hồ sơ (`name`, `phone`, `id_number`, `birth_date`,
`gender`, `email`, `address`, `department`, `job_title`, `start_date`) · `user_id` UNIQUE NULL (tài khoản liên kết) · `pay_branch_id` ·
`status` · thiết lập lương: `salary_basis` (`SHIFT`/`HOUR`/`STANDARD_DAY`/`FIXED`/NULL), `base_rate` money, `standard_days` 1–31,
`overtime_per_hour` money, `bonus_tiers` / `allowances` / `deductions` jsonb (tiền dạng chuỗi), `commission_table_id` · `deleted_at`.
**`employee_branches`** (`employee_id`, `branch_id`) — chi nhánh làm việc. **`work_shifts`**: `branch_id`, `name`, `start_time` /
`end_time` text HH:MM (kết thúc ≤ bắt đầu = qua đêm), `status`. **`work_schedules`**: UNIQUE (`employee_id`, `shift_id`, `work_date`).
**`attendances`**: UNIQUE (`employee_id`, `shift_id`, `work_date`) · `status` (`WORKED`/`LEAVE_PAID`/`LEAVE_UNPAID`) · `check_in`/`check_out`
HH:MM · phút (integer, đếm thời gian): `worked_minutes`, `late_minutes`, `early_minutes`, `overtime_minutes`.
**`commission_tables`** (`name`, `status`, `branch_ids uuid[]` NULL = mọi chi nhánh) + **`commission_table_items`** (1 trong `product_id` /
`category_id`; `kind` PERCENT → `commission_ratio numeric(9,4)` ≤ 100, AMOUNT → `amount` money / đơn vị).
**`paysheets`**: `code` BL000001 · `branch_id` · `period_start` / `period_end` date · `status` `DRAFT`/`LOCKED`/`CANCELLED` · `total`.
**`payslips`**: `code` PL000001 · UNIQUE (`paysheet_id`, `employee_id`) · đếm ca / ngày / phút / lần muộn / lần sớm · `revenue`,
`base_salary`, `overtime_pay`, `bonus`, `commission`, `allowance`, `deduction`, `extra_bonus`, `extra_deduction`, `total` money ·
CHECK `total = Σ khoản cộng − Σ khoản trừ` · `setup` jsonb (thiết lập lương chụp lúc tính).
Trả lương: `cash_docs` PC với `related_doc_type = 'PAYSLIP'`, `related_doc_id` = phiếu lương (không thêm bảng).

## 11. Quan hệ chính (tóm tắt)
```
branches 1─n warehouses 1─n stock_balances n─1 products
branches 1─n branch_costs n─1 products            (giá vốn hàng × chi nhánh)
products(đơn vị) n─1 products(đơn vị cơ bản)      (master_unit_id)
customers / suppliers n─1 branches                 (QĐ-09) 1─1 customer_stats / supplier_stats
<chứng từ> 1─n <dòng>  ──(doc_type, doc_id)──►  stock_movements, partner_ledger, cash_vouchers, point_ledger
stock_movements(đảo) ─reverses_movement_id─► stock_movements(gốc)
cash_vouchers(đảo) ─reverses_voucher_id─► cash_vouchers(gốc)
open_debt_items ◄─ debt_allocations (credit ↔ debit)
```

---

## 12. Mã chứng từ, loại chứng từ (`DocType`) và bảng

| DocType | Bảng đầu | Tiền tố mã | Nguồn số |
|---|---|---|---|
| HD | invoices | HD | `seq_code_hd` |
| HDO | invoices | HDO-<mã máy>- | `device_seq` của máy |
| TH | sales_returns | TH | `seq_code_th` |
| PN | purchase_receipts | PN | `seq_code_pn` |
| THN | purchase_returns | THN | `seq_code_thn` |
| CH | transfers | CH | `seq_code_ch` |
| KK | stocktakes | KK | `seq_code_kk` |
| XH | disposals | XH | `seq_code_xh` |
| XD | internal_issues | XD | `seq_code_xd` |
| PT / PC | cash_docs (tay) · cash_vouchers (mọi phiếu) | PT / PC | `seq_code_pt`, `seq_code_pc` |
| CKTT | payment_discounts | CKTT | `seq_code_cktt` |
| DCN | debt_adjustments | DCN | `seq_code_dcn` |
| KC | shifts | KC | `seq_code_kc` |
| SX, DH, DHN | (GĐ2) | SX, DH, DHN | `seq_code_sx`, `seq_code_dh`, `seq_code_dhn` (tạo sẵn) |
| — | products / customers / suppliers / negative_stock_alerts | SP / KH / NCC / CB | `seq_code_sp`, `seq_code_kh`, `seq_code_ncc`, `seq_code_cb` |

---

## 13. SEQUENCE, trigger, hàm SQL

### 13.1 Sequence sinh mã (12 §3.2)
- `CREATE SEQUENCE seq_code_<x> AS bigint START 1 NO CYCLE;` cho từng dòng bảng mục 12.
- Định dạng: tiền tố + số đệm 6 chữ số (`HD000123`); vượt 999999 thì tự dài thêm. Hàm ứng dụng `CodeProvider.next(docType)` gọi `nextval` (có thể nhảy số, không trùng).
- Quy tắc "theo thời gian" / "ngẫu nhiên" (thiết lập): sinh ở ứng dụng + UNIQUE `code`, trùng thì sinh lại.
- Hóa đơn sửa: mã gốc + `.NN` — lấy NN = số bản sửa trước của mã gốc + 1 (đọc trong giao dịch đã khóa dòng hóa đơn gốc).

### 13.2 Trigger `bump_sync_txid` (12 §6.5)
```sql
CREATE FUNCTION bump_sync_txid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.txid := pg_current_xact_id(); RETURN NEW; END $$;
-- cho mỗi bảng trong 13.4:
CREATE TRIGGER trg_<t>_txid BEFORE INSERT OR UPDATE ON <t> FOR EACH ROW EXECUTE FUNCTION bump_sync_txid();
```

### 13.2b Hàm `bo_dau(text)` (migration 0015, CR-031)
Bỏ dấu tiếng Việt + chữ thường (`translate` sau `normalize(NFC)`), IMMUTABLE — dùng cho tìm hàng không dấu / nhiều từ
(`modules/catalog/search-sql.ts`). Không cần extension `unaccent`.

### 13.3 Trigger tombstone
```sql
CREATE FUNCTION write_sync_tombstone() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO sync_tombstones(entity, entity_key, branch_id)
  VALUES (TG_TABLE_NAME, to_jsonb(OLD) - 'txid', (to_jsonb(OLD)->>'branch_id')::uuid);
  RETURN OLD;
END $$;
CREATE TRIGGER trg_<t>_tomb AFTER DELETE ON <t> FOR EACH ROW EXECUTE FUNCTION write_sync_tombstone();
```
(`entity_key` lưu cả dòng cũ trừ `txid` — đủ khóa chính; máy bán tự lấy cột khóa.)

### 13.4 Danh sách bảng đồng bộ xuống máy bán (có `txid` + trigger `bump_sync_txid`)
`branches`, `warehouses`, `roles`, `role_permissions`*, `user_branch_roles`*, `user_permission_overrides`*, `settings`, `categories`, `brands`, `products`, `product_barcodes`*, `product_attributes`*, `product_branch_status`, `product_formulas`*, `price_books`, `price_book_scopes`*, `price_book_items`*, `customers`, `customer_groups`, `customer_group_members`*, `customer_stats`, `cash_funds`, `cash_fund_branches`*, `sale_channels`, `surcharge_types`, `stock_balances`.
(* = có xóa cứng → thêm trigger tombstone.) Test S02: mọi bảng trong danh sách có đủ trigger; UPDATE 1 dòng làm đổi `txid`.
- `users`: máy bán nhận qua API đăng nhập (không đồng bộ bảng, tránh lộ mật khẩu băm).

### 13.5 Quyền CSDL
- Role `app_rw` (ứng dụng): đủ quyền trừ UPDATE/DELETE trên `audit_logs`; DELETE trên bảng sổ (`stock_movements`, `partner_ledger`, `cash_vouchers`, `point_ledger`) bị REVOKE. Ranh giới module ghi bảng nào: dependency-cruiser (hợp đồng mục 1), không dùng role theo module ở GĐ1.

---

## 14. Khóa thiết lập (`settings`) và giá trị mặc định

| Khóa | Phạm vi | Mặc định | Nguồn |
|---|---|---|---|
| `code_rule` | SYSTEM | 'SEQUENTIAL' | 01 A3 |
| `return_days`, `return_overdue_rule` | SYSTEM | 7, 'BLOCK' | CR-054: mặc định chặn trả hàng quá hạn |
| `allow_sell_reserved` | SYSTEM | false | |
| `print_quote`, `confirm_before_pay` | SYSTEM | true, false | |
| `surcharge_enabled` | SYSTEM | true | |
| `cash_rounding` | BRANCH | 'NONE' | ('NONE','HUNDRED','THOUSAND') |
| `debt_limit_mode` | SYSTEM | 'WARN' | ('WARN','BLOCK') |
| `block_cash_overdraft` | SYSTEM | false | chặn chi vượt tồn quỹ tiền mặt |
| `vat_enabled` | SYSTEM | false | QĐ-17 |
| `vat_entity_type`, `vat_method`, `vat_default_rate`, `price_includes_vat` | SYSTEM | 'ENTERPRISE', 'DEDUCTION', 8, true | khi bật VAT (giá trị khởi đầu — cần chủ dự án xác nhận 8%) |
| `lot_tracking_enabled` | SYSTEM | false | QĐ-16 |
| `serial_tracking_enabled` | BRANCH | false | Quản lý Serial/IMEI ở chi nhánh (CR-035, sửa QĐ-16; migration 0017 chép giá trị SYSTEM cũ sang từng chi nhánh) |
| `allow_negative_stock` | SYSTEM | false | Cho phép giao dịch khi hết tồn kho (CR-032, sửa QĐ-03) |
| `purchase_cost_enabled` | SYSTEM | true | |
| `shift_required` | BRANCH | false | kết ca — mặc định tắt từ 03/12 (CR-018, migration 0010) |
| `shift_open_time_editable` | SYSTEM | false | |
| `product_group_scope_enabled` | SYSTEM | false | |
| `owner_manager_mode` (quản lý theo người phụ trách) | SYSTEM | false | |
| `transfer_overdue_days` | SYSTEM | 3 | 03 B5 |
| `shift_diff_threshold` | SYSTEM | 50000 | 04 C5 — vượt ngưỡng → quản lý xác nhận; lệch ≠ 0 luôn phải ghi lý do (CR-055) |
| `period_lock_monthly` | SYSTEM | true | |
| `loyalty_enabled` | SYSTEM | false | Gói 3 (CR-021): tích điểm cho khách có hồ sơ |
| `loyalty_earn_amount` | SYSTEM | 100000 | số đồng khách trả cho hàng tích điểm = 1 điểm (≥ 1.000) |
| `loyalty_redeem_enabled` | SYSTEM | false | cho thanh toán bằng điểm (phương thức POINTS) |
| `loyalty_point_value` | SYSTEM | 1000 | giá trị 1 điểm (đồng) |
| `loyalty_redeem_min_points` | SYSTEM | 0 | số điểm tối thiểu mỗi lần đổi |
| `txn_time_locked_doc_types` | SYSTEM | `[]` | CR-050: loại chứng từ (HD, TH, PN, THN, XH, XD) không đổi được thời gian giao dịch — kể cả Chủ cửa hàng |
| `customer_required_fields` | SYSTEM | `["phone"]` | CR-050: trường bắt buộc khi tạo khách (phone, email, gender, birthDate, address, group); không áp cho nhập file / khách offline |
| **Không có khóa**: bán âm kho online, ghi nợ khách lẻ, đổi thời gian giao dịch, chặn hủy HĐĐT, khách/NCC dùng chung, phương pháp giá vốn — đều là quy tắc cố định (QĐ-01, 02, 03, 09, 11, 13). | | | |

---

## 15. Tự kiểm

### 15.1 Mọi thực thể trong đặc tả đã có bảng hoặc ghi "để GĐ2"
| Đặc tả | Thực thể | Kết quả |
|---|---|---|
| 01 A1 | users, roles, role_permissions, user_branch_roles, user_permission_overrides, user_access_windows, user_product_group_scopes, sessions, devices | Có (1.3–1.11) |
| 01 A2 | branches, warehouses | Có |
| 01 A3–A5 | settings, audit_logs, print_templates | Có; thêm `notifications` |
| 02 B1 | categories, brands, shelves, products, product_attributes, product_images, product_shelves, product_branch_status, product_formulas, barcodes | Có (`barcodes` → `product_barcodes`) |
| 02 B2 | price_books, price_book_scopes, price_book_items, price_history, user_device_prefs | Có |
| 02 B6 | product_lots, lot_balances, product_serials | Có (tạo sẵn); `*_line_lots/serials` → GĐ2 |
| 03 | stock_balances, branch_costs, stock_movements, stocktakes(+lines), disposals(+lines), disposal_reasons, internal_issues(+lines, types), transfers(+lines), transfer_discrepancies | Có; `*_line_serials` → GĐ2 |
| 00 §11 | negative_stock_alerts | Có |
| 04 C1–C2 | invoices, invoice_lines, invoice_line_components, invoice_surcharges, invoice_payments | Có; `invoice_line_lots/serials`, `invoice_promotions/vouchers/coupons/deliveries` → GĐ2/3 |
| 04 C3 | returns → `sales_returns`, `sales_return_lines`, `sales_return_line_components`, `sales_return_surcharges` | Có; serial → GĐ2 |
| 04 C5 | shifts, shift_totals, shift_cash_counts | Có |
| 04 C6a, 05 C6b | orders, purchase_orders | GĐ2 |
| 05 C4 | purchase_receipts(+lines, costs, versions), purchase_returns(+lines), purchase_cost_types(+branches) | Có; serial → GĐ2 |
| 05 D2, 06 | suppliers, supplier_groups, customers, customer_groups, customer_group_members, customer_stats, debt_allocations | Có; `supplier_stats`, `open_debt_items` thêm |
| 07 E1 | cash_funds, cash_fund_branches, cash_voucher_types, cash_vouchers | Có; phiếu tay tách thành `cash_docs` (+allocations); `fund_daily` |
| 07 E2 | qr_requests, bank_transactions | GĐ2 |
| 08 | promotions…, vouchers, coupons, loyalty_settings; point_ledger | GĐ2; `point_ledger` tạo sẵn |
| 09 | employees… | GĐ3 |
| 11 | einvoice… | GĐ2 |
| 12 | processed_client_events, outbox_events, cost_recalc_queue, sync_tombstones, fund_daily, bảng tổng hợp ngày | Có (9.10–9.17) |
| 12 §6 | sync (sessions, cursors, offline issues) | Có (mục 8) |

### 15.2 Kiểu tiền / SL / giá đúng 12 §1.1
- Mọi cột tên `*qty*`, `on_hand*`, `conversion_value`, `reserved`, `on_order`, `min_qty`, `max_qty`, `base_qty` → `numeric(18,4)`.
- `*_price` (trừ `net_unit_price`, `transfer_price`), `formula_value` → `numeric(18,4)`; `unit_cost*`, `avg_cost`, `cost_after`, `net_unit_price`, `transfer_price` → `numeric(18,6)`.
- `*value*` (giá trị kho), `value_change`, `cost_adjustment`, `step_value`, `cogs`, `cost_amount`, `branch_value_after` → `numeric(20,4)`.
- Mọi cột tiền (`amount`, `total*`, `paid`, `debt`, `discount`, `line_amount`, `net_amount`, `pre_tax*`, `vat_*`, `gross*`, `refund*`, `surcharge*`, `*_cash`, `difference`, `debt_limit`) → `numeric(18,2)`.
- Test S02 (information_schema) kiểm theo đúng quy tắc tên ở trên; cột ngoại lệ liệt kê tường minh trong test.
- Không có cột tiền / SL / giá kiểu `integer`, `real`, `double precision`.

### 15.3 Bảng theo chi nhánh có `branch_id`
- Có `branch_id NN`: warehouses, devices, customers, suppliers, cash_docs, payment_discounts, debt_adjustments, mọi chứng từ (khối CT), shifts, stock_movements, stock_balances, branch_costs, partner_ledger, debt_allocations, open_debt_items, customer_stats, supplier_stats, cash_vouchers, fund_daily, point_ledger, daily_*, negative_stock_alerts, offline_invoice_issues, sync_sessions.
- `branch_id` NULL có chủ đích: `cash_funds` (ngân hàng/ví dùng nhiều chi nhánh — qua `cash_fund_branches`), `settings` (SYSTEM), `print_templates`, `notifications`, `audit_logs`, `sync_tombstones`.
- Danh mục dùng chung (không `branch_id`): products, categories, brands, price_books (phạm vi qua scopes), customer_groups (qua `branch_scope`), surcharge_types, purchase_cost_types.

### 15.4 Bảng sổ chỉ do posting-engine ghi
- Gói `posting-engine` sở hữu mục 9 (17 bảng) + cột ⚙ trên bảng module khác (`*_lines.unit_cost`, `value`, `cost_amount`, `qty_returned`, `refunded_*`, `transfer_price`, `product_serials.status…`, `debt_adjustments.delta`, `invoice_payments.cash_voucher_id`, `transfers.price_locked_mismatch`, `stocktakes.total_diff_value`, `disposals.total_value`, `internal_issues.total_value`).
- Luật dependency-cruiser (S02): chỉ `packages/posting-engine` được import bảng ở mục 9 từ `packages/db-schema/ledger`; module ở `apps/api` không import được. Test cố ý vi phạm để chắc luật chạy.

### 15.5 Khác so với tên dự kiến ở hợp đồng mục 2 (đã sửa hợp đồng)
- `damage_issues` → **`disposals`** (theo tài liệu 03).
- `payment_methods` (bảng) → **enum** trong contracts (cột `method`).
- Phiếu thu/chi tay: thêm **`cash_docs`**, `cash_doc_allocations`; chiết khấu thanh toán **`payment_discounts`**; điều chỉnh công nợ **`debt_adjustments`**.
- `purchase_receipts (+ lines, costs)` thêm **`purchase_receipt_versions`**.
- `locations` → **`shelves`**; `product_barcodes` giữ; `lots` → **`product_lots`**.
- `sales`: thêm `sale_channels`, `surcharge_types`, `shift_totals`, `shift_cash_counts`, `sales_return_line_components`, `sales_return_surcharges`.
- posting-engine: thêm **`open_debt_items`**, **`daily_product_stats`**, **`daily_branch_metrics`** (tên cụ thể của "các bảng tổng hợp ngày").
- `catalog`: thêm `product_images`, `product_shelves`, `product_branch_status`, `price_history`, `user_device_prefs`, `product_serials` (trạng thái do posting-engine ghi).

### 15.6 Chỗ tự quyết (kỹ thuật) cần chủ dự án biết
1. Phiếu nhập "Mở phiếu": giữ 1 dòng đầu, lưu bản cũ dạng snapshot JSON + `doc_version` trên dòng sổ (thay vì tạo dòng đầu mới) → mã luôn duy nhất, đúng tài liệu 05.
2. `open_debt_items`: bảng đệm thêm để phân bổ "cũ nhất trước" và tuổi nợ chạy nhanh; dựng lại được từ sổ (bất biến 4).
3. Đồng bộ `customer_stats` xuống máy bán (nợ, điểm hiện trên màn hình bán khi offline).
4. `processed_client_events.request_hash`: gửi lại cùng `Idempotency-Key` mà nội dung khác → `409 IDEMPOTENCY_IN_PROGRESS`/xung đột thay vì trả kết quả cũ.
5. `SAME_BRANCH_MOVE` thêm vào `step_kind` (chuyển kho cùng chi nhánh không gọi `applyStockStep` — 12 §1.4). Kiểu `StockStepKind` trong hợp đồng mục 3.2 giữ 4 giá trị; giá trị thứ 5 chỉ ở CSDL và posting-engine.

Tổng: **≈ 86 bảng** GĐ1 (gồm 9 bảng tạo sẵn cho GĐ2), 21 sequence, 2 hàm trigger.

### CR-044 (04/12/2026) — quyền bộ đếm mã
- Migration `0023_quyen-bo-dem-ma.sql`: `app_rw` được `UPDATE` trên `seq_code_sp`, `seq_code_cb`, `seq_code_kh`, `seq_code_ncc` (mã tự sinh nhảy bộ đếm bằng `setval`); `infra/scripts/quyen.sql` cấp cùng quyền.

## Bổ sung 20/12/2026 — Đặt hàng nhập (CR-065, migration 0036)

| Bảng | Cột chính | Ghi chú |
| --- | --- | --- |
| `purchase_orders` | `id`, `code` (DHN), `branch_id`, `supplier_id`, `status` (DRAFT / CONFIRMED / COMPLETED / CANCELLED), `txn_time`, `expected_date`, `note`, `total`, `created_by`, `updated_by`, `completed_at`, `cancelled_by`, `cancelled_at`, `cancel_reason`, `client_uuid`, `discount`, `costs` (jsonb), `cost_total` (0037) | Không ghi sổ. Module `purchasing` ghi. `total` = tiền hàng sau giảm giá dòng; cần trả NCC = `total − discount + cost_total`; trả trước = phiếu chi `related_doc_type` 'PURCHASE_ORDER' (CR-066). |
| `purchase_order_lines` | `id`, `order_id`, `line_no`, `product_id`, `qty`, `unit_price`, `line_amount`, `note`, `discount` (0037) | `line_amount = round(unit_price × qty)`; thành tiền dòng = `line_amount − discount` |
| `purchase_receipts.purchase_order_id` | khóa ngoại → `purchase_orders(id)` | Số đã nhập của phiếu đặt tính lúc đọc từ phiếu nhập đã hoàn thành. |
