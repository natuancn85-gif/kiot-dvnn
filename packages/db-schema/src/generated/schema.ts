// TỰ SINH bằng scripts-gen.mjs — KHÔNG SỬA TAY. Sửa migration SQL rồi sinh lại.
import { pgTable, uniqueIndex, foreignKey, check, uuid, timestamp, text, boolean, index, unique, date, smallint, time, bigint, jsonb, numeric, integer, primaryKey, pgSequence } from "drizzle-orm/pg-core"
import { xid8 } from "../types"
import { sql } from "drizzle-orm"


export const auditLogsIdSeq = pgSequence("audit_logs_id_seq", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeHd = pgSequence("seq_code_hd", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeTh = pgSequence("seq_code_th", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodePn = pgSequence("seq_code_pn", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeThn = pgSequence("seq_code_thn", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeCh = pgSequence("seq_code_ch", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeKk = pgSequence("seq_code_kk", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeXh = pgSequence("seq_code_xh", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeXd = pgSequence("seq_code_xd", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeSx = pgSequence("seq_code_sx", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodePt = pgSequence("seq_code_pt", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodePc = pgSequence("seq_code_pc", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeCktt = pgSequence("seq_code_cktt", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeDcn = pgSequence("seq_code_dcn", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeKc = pgSequence("seq_code_kc", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeDh = pgSequence("seq_code_dh", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeDhn = pgSequence("seq_code_dhn", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeSp = pgSequence("seq_code_sp", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeKh = pgSequence("seq_code_kh", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeNcc = pgSequence("seq_code_ncc", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeCb = pgSequence("seq_code_cb", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const seqCodeM = pgSequence("seq_code_m", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })
export const taxDeclarationCodeSeq = pgSequence("tax_declaration_code_seq", {  startWith: "1", increment: "1", minValue: "1", maxValue: "9223372036854775807", cache: "1", cycle: false })

export const users = pgTable("users", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	username: text().notNull(),
	passwordHash: text("password_hash").notNull(),
	displayName: text("display_name").notNull(),
	phone: text(),
	email: text(),
	status: text().default('ACTIVE').notNull(),
	isOwner: boolean("is_owner").default(false).notNull(),
	twoFactorSecret: text("two_factor_secret"),
	deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("users_owner_uq").using("btree", table.isOwner.asc().nullsLast().op("bool_ops")).where(sql`is_owner`),
	uniqueIndex("users_username_uq").using("btree", sql`lower(username)`),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [table.id],
			name: "users_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [table.id],
			name: "users_updated_by_fkey"
		}),
	check("users_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const branches = pgTable("branches", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	code: text().notNull(),
	name: text().notNull(),
	phone: text(),
	address: text(),
	area: text(),
	ward: text(),
	pickupAddress: text("pickup_address"),
	status: text().default('ACTIVE').notNull(),
	lockDate: date("lock_date"),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("branches_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "branches_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "branches_updated_by_fkey"
		}),
	unique("branches_code_key").on(table.code),
	check("branches_code_check", sql`code ~ '^[A-Z0-9]{2,4}$'::text`),
	check("branches_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const warehouses = pgTable("warehouses", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	branchId: uuid("branch_id").notNull(),
	code: text().notNull(),
	name: text().notNull(),
	allowsDirectSale: boolean("allows_direct_sale").default(true).notNull(),
	isDefault: boolean("is_default").default(false).notNull(),
	status: text().default('ACTIVE').notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	uniqueIndex("warehouses_default_uq").using("btree", table.branchId.asc().nullsLast().op("uuid_ops")).where(sql`is_default`),
	index("warehouses_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "warehouses_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "warehouses_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "warehouses_updated_by_fkey"
		}),
	unique("warehouses_branch_id_code_key").on(table.branchId, table.code),
	check("warehouses_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const roles = pgTable("roles", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	name: text().notNull(),
	isSystem: boolean("is_system").default(false).notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("roles_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "roles_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "roles_updated_by_fkey"
		}),
	unique("roles_name_key").on(table.name),
]);

export const userAccessWindows = pgTable("user_access_windows", {
	id: uuid().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	weekday: smallint().notNull(),
	startTime: time("start_time").notNull(),
	endTime: time("end_time").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "user_access_windows_user_id_fkey"
		}),
	check("user_access_windows_weekday_check", sql`(weekday >= 1) AND (weekday <= 7)`),
]);

export const devices = pgTable("devices", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	name: text().notNull(),
	status: text().default('ACTIVE').notNull(),
	lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: 'string' }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	lastClockOffsetMs: bigint("last_clock_offset_ms", { mode: "number" }),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	lastDeviceSeq: bigint("last_device_seq", { mode: "number" }).default(0).notNull(),
	installId: uuid("install_id"),
}, (table) => [
	uniqueIndex("devices_install_id_uq").using("btree", table.installId.asc().nullsLast().op("uuid_ops")).where(sql`(install_id IS NOT NULL)`),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "devices_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "devices_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "devices_updated_by_fkey"
		}),
	unique("devices_code_key").on(table.code),
	check("devices_code_check", sql`code ~ '^M[0-9]{3,5}$'::text`),
	check("devices_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'REVOKED'::text])`),
]);

export const sessions = pgTable("sessions", {
	id: uuid().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	deviceId: uuid("device_id"),
	refreshTokenHash: text("refresh_token_hash").notNull(),
	ip: text(),
	userAgent: text("user_agent"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'string' }),
	lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("sessions_user_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.deviceId],
			foreignColumns: [devices.id],
			name: "sessions_device_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "sessions_user_id_fkey"
		}),
	unique("sessions_refresh_token_hash_key").on(table.refreshTokenHash),
]);

export const settings = pgTable("settings", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	scope: text().notNull(),
	branchId: uuid("branch_id"),
	key: text().notNull(),
	value: jsonb().notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("settings_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "settings_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "settings_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "settings_updated_by_fkey"
		}),
	unique("settings_scope_branch_id_key_key").on(table.scope, table.branchId, table.key),
	check("settings_check", sql`(scope = 'SYSTEM'::text) = (branch_id IS NULL)`),
	check("settings_scope_check", sql`scope = ANY (ARRAY['SYSTEM'::text, 'BRANCH'::text])`),
]);

export const purchaseOrders = pgTable("purchase_orders", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	supplierId: uuid("supplier_id"),
	status: text().default('DRAFT').notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	expectedDate: date("expected_date"),
	note: text(),
	total: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	createdBy: uuid("created_by").notNull(),
	updatedBy: uuid("updated_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	completedAt: timestamp("completed_at", { withTimezone: true, mode: 'string' }),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	clientUuid: uuid("client_uuid").notNull(),
	discount: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	costs: jsonb().default([]).notNull(),
	costTotal: numeric("cost_total", { precision: 18, scale:  2 }).default('0').notNull(),
}, (table) => [
	index("purchase_orders_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("uuid_ops")),
	index("purchase_orders_supplier_idx").using("btree", table.supplierId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "purchase_orders_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "purchase_orders_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "purchase_orders_created_by_fkey"
		}),
	foreignKey({
			columns: [table.supplierId],
			foreignColumns: [suppliers.id],
			name: "purchase_orders_supplier_id_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "purchase_orders_updated_by_fkey"
		}),
	unique("purchase_orders_code_key").on(table.code),
	unique("purchase_orders_client_uuid_key").on(table.clientUuid),
	check("purchase_orders_check", sql`(status = 'CANCELLED'::text) = (cancelled_at IS NOT NULL)`),
	check("purchase_orders_status_check", sql`status = ANY (ARRAY['DRAFT'::text, 'CONFIRMED'::text, 'COMPLETED'::text, 'CANCELLED'::text])`),
	check("purchase_orders_total_check", sql`total >= (0)::numeric`),
]);

export const purchaseOrderLines = pgTable("purchase_order_lines", {
	id: uuid().primaryKey().notNull(),
	orderId: uuid("order_id").notNull(),
	lineNo: integer("line_no").notNull(),
	productId: uuid("product_id").notNull(),
	qty: numeric({ precision: 18, scale:  4 }).notNull(),
	unitPrice: numeric("unit_price", { precision: 18, scale:  4 }).default('0').notNull(),
	lineAmount: numeric("line_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	note: text(),
	discount: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
}, (table) => [
	index("purchase_order_lines_product_idx").using("btree", table.productId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [purchaseOrders.id],
			name: "purchase_order_lines_order_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "purchase_order_lines_product_id_fkey"
		}),
	unique("purchase_order_lines_order_id_line_no_key").on(table.orderId, table.lineNo),
	check("purchase_order_lines_qty_check", sql`qty > (0)::numeric`),
	check("purchase_order_lines_unit_price_check", sql`unit_price >= (0)::numeric`),
]);

export const notifications = pgTable("notifications", {
	id: uuid().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	branchId: uuid("branch_id"),
	template: text().notNull(),
	data: jsonb().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	readAt: timestamp("read_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("notifications_alert_event_idx").using("btree", sql`((data ->> '_eventId'::text))`).where(sql`(template = ANY (ARRAY['doc.cancelled'::text, 'doc.alert'::text]))`),
	index("notifications_user_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops"), table.readAt.asc().nullsLast().op("timestamptz_ops"), table.createdAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "notifications_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "notifications_user_id_fkey"
		}),
]);

export const printTemplates = pgTable("print_templates", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	docType: text("doc_type").notNull(),
	name: text().notNull(),
	paperSize: text("paper_size").notNull(),
	html: text().notNull(),
	isDefault: boolean("is_default").default(false).notNull(),
	branchId: uuid("branch_id"),
}, (table) => [
	uniqueIndex("print_templates_default_uq").using("btree", table.docType.asc().nullsLast().op("text_ops"), table.branchId.asc().nullsLast().op("text_ops")).where(sql`is_default`),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "print_templates_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "print_templates_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "print_templates_updated_by_fkey"
		}),
	check("print_templates_paper_size_check", sql`paper_size = ANY (ARRAY['K57'::text, 'K80'::text, 'A5'::text, 'A4'::text, 'LABEL'::text])`),
]);

export const categories = pgTable("categories", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	parentId: uuid("parent_id"),
	name: text().notNull(),
	level: smallint().notNull(),
	sortOrder: integer("sort_order").default(0).notNull(),
	deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'string' }),
	txid: xid8("txid").notNull(),
}, (table) => [
	uniqueIndex("categories_name_uq").using("btree", sql`parent_id`, sql`lower(name)`).where(sql`(deleted_at IS NULL)`),
	index("categories_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "categories_created_by_fkey"
		}),
	foreignKey({
			columns: [table.parentId],
			foreignColumns: [table.id],
			name: "categories_parent_id_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "categories_updated_by_fkey"
		}),
	check("categories_level_check", sql`(level >= 1) AND (level <= 3)`),
	check("categories_name_check", sql`length(name) <= 125`),
]);

export const shelves = pgTable("shelves", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	name: text().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "shelves_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "shelves_updated_by_fkey"
		}),
	unique("shelves_name_key").on(table.name),
]);

export const products = pgTable("products", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	code: text().notNull(),
	barcode: text(),
	name: text().notNull(),
	fullName: text("full_name").notNull(),
	type: text().default('GOODS').notNull(),
	categoryId: uuid("category_id").notNull(),
	brandId: uuid("brand_id"),
	masterProductId: uuid("master_product_id"),
	masterUnitId: uuid("master_unit_id"),
	unitName: text("unit_name").default('').notNull(),
	conversionValue: numeric("conversion_value", { precision: 18, scale:  4 }).default('1').notNull(),
	basePrice: numeric("base_price", { precision: 18, scale:  4 }).default('0').notNull(),
	weight: numeric({ precision: 18, scale:  4 }),
	allowsSale: boolean("allows_sale").default(true).notNull(),
	isRewardPoint: boolean("is_reward_point").default(true).notNull(),
	isLotTracked: boolean("is_lot_tracked").default(false).notNull(),
	lotRequired: boolean("lot_required").default(false).notNull(),
	isSerialTracked: boolean("is_serial_tracked").default(false).notNull(),
	serialRequired: boolean("serial_required").default(false).notNull(),
	isManufactured: boolean("is_manufactured").default(false).notNull(),
	vatRateSale: numeric("vat_rate_sale", { precision: 9, scale:  4 }),
	vatRatePurchase: numeric("vat_rate_purchase", { precision: 9, scale:  4 }),
	vatCategorySale: text("vat_category_sale"),
	applyTaxReduction: boolean("apply_tax_reduction").default(false).notNull(),
	minQty: numeric("min_qty", { precision: 18, scale:  4 }),
	maxQty: numeric("max_qty", { precision: 18, scale:  4 }),
	description: text(),
	status: text().default('ACTIVE').notNull(),
	deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'string' }),
	txid: xid8("txid").notNull(),
	imageUrl: text("image_url"),
}, (table) => [
	uniqueIndex("products_barcode_uq").using("btree", table.barcode.asc().nullsLast().op("text_ops")).where(sql`((barcode IS NOT NULL) AND (deleted_at IS NULL))`),
	index("products_category_idx").using("btree", table.categoryId.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("products_code_lower_uq").using("btree", sql`lower(code)`),
	index("products_code_trgm").using("gin", table.code.asc().nullsLast().op("gin_trgm_ops")),
	index("products_master_product_idx").using("btree", table.masterProductId.asc().nullsLast().op("uuid_ops")),
	index("products_master_unit_idx").using("btree", table.masterUnitId.asc().nullsLast().op("uuid_ops")),
	index("products_name_trgm").using("gin", sql`lower(full_name)`),
	index("products_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.brandId],
			foreignColumns: [brands.id],
			name: "products_brand_id_fkey"
		}),
	foreignKey({
			columns: [table.categoryId],
			foreignColumns: [categories.id],
			name: "products_category_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "products_created_by_fkey"
		}),
	foreignKey({
			columns: [table.masterProductId],
			foreignColumns: [table.id],
			name: "products_master_product_id_fkey"
		}),
	foreignKey({
			columns: [table.masterUnitId],
			foreignColumns: [table.id],
			name: "products_master_unit_id_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "products_updated_by_fkey"
		}),
	unique("products_code_key").on(table.code),
	check("products_base_price_check", sql`base_price >= (0)::numeric`),
	check("products_check", sql`(master_unit_id IS NULL) OR (master_unit_id <> id)`),
	check("products_check1", sql`(master_unit_id IS NOT NULL) OR (conversion_value = (1)::numeric)`),
	check("products_check2", sql`(NOT is_serial_tracked) OR (conversion_value = trunc(conversion_value))`),
	check("products_check3", sql`(type <> 'COMBO'::text) OR ((NOT is_lot_tracked) AND (NOT is_serial_tracked))`),
	check("products_conversion_value_check", sql`conversion_value > (0)::numeric`),
	check("products_image_url_check", sql`(image_url IS NULL) OR (length(image_url) <= 1000)`),
	check("products_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
	check("products_type_check", sql`type = ANY (ARRAY['GOODS'::text, 'SERVICE'::text, 'COMBO'::text])`),
	check("products_vat_category_sale_check", sql`vat_category_sale = ANY (ARRAY['RATE'::text, 'KCT'::text, 'KKKNT'::text])`),
]);

export const productBarcodes = pgTable("product_barcodes", {
	id: uuid().primaryKey().notNull(),
	productId: uuid("product_id").notNull(),
	barcode: text().notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("product_barcodes_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "product_barcodes_product_id_fkey"
		}),
	unique("product_barcodes_barcode_key").on(table.barcode),
]);

export const productAttributes = pgTable("product_attributes", {
	id: uuid().primaryKey().notNull(),
	productId: uuid("product_id").notNull(),
	name: text().notNull(),
	value: text().notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("product_attributes_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "product_attributes_product_id_fkey"
		}),
	unique("product_attributes_product_id_name_key").on(table.productId, table.name),
]);

export const productImages = pgTable("product_images", {
	id: uuid().primaryKey().notNull(),
	productId: uuid("product_id").notNull(),
	url: text().notNull(),
	sortOrder: integer("sort_order").default(0).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "product_images_product_id_fkey"
		}),
]);

export const productFormulas = pgTable("product_formulas", {
	id: uuid().primaryKey().notNull(),
	productId: uuid("product_id").notNull(),
	componentId: uuid("component_id").notNull(),
	quantity: numeric({ precision: 18, scale:  4 }).notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("product_formulas_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.componentId],
			foreignColumns: [products.id],
			name: "product_formulas_component_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "product_formulas_product_id_fkey"
		}),
	unique("product_formulas_product_id_component_id_key").on(table.productId, table.componentId),
	check("product_formulas_check", sql`product_id <> component_id`),
	check("product_formulas_quantity_check", sql`quantity > (0)::numeric`),
]);

export const priceBooks = pgTable("price_books", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	name: text().notNull(),
	startAt: timestamp("start_at", { withTimezone: true, mode: 'string' }),
	endAt: timestamp("end_at", { withTimezone: true, mode: 'string' }),
	status: text().default('ACTIVE').notNull(),
	baseSource: text("base_source"),
	basePriceBookId: uuid("base_price_book_id"),
	formulaLevel: smallint("formula_level").default(0).notNull(),
	formulaType: text("formula_type"),
	formulaValue: numeric("formula_value", { precision: 18, scale:  4 }),
	rounding: text().default('NONE').notNull(),
	autoUpdate: boolean("auto_update").default(false).notNull(),
	autoAddProducts: boolean("auto_add_products").default(false).notNull(),
	outsideRule: text("outside_rule").default('ALLOW_WARN').notNull(),
	isUpdating: boolean("is_updating").default(false).notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("price_books_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.basePriceBookId],
			foreignColumns: [table.id],
			name: "price_books_base_price_book_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "price_books_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "price_books_updated_by_fkey"
		}),
	unique("price_books_name_key").on(table.name),
	check("price_books_base_source_check", sql`base_source = ANY (ARRAY['GENERAL'::text, 'PRICEBOOK'::text, 'COST'::text, 'LAST_PURCHASE'::text])`),
	check("price_books_check", sql`(base_price_book_id IS NULL) OR (base_price_book_id <> id)`),
	check("price_books_check1", sql`(base_source = 'PRICEBOOK'::text) = (base_price_book_id IS NOT NULL)`),
	check("price_books_formula_level_check", sql`(formula_level >= 0) AND (formula_level <= 2)`),
	check("price_books_formula_type_check", sql`formula_type = ANY (ARRAY['PERCENT'::text, 'AMOUNT'::text])`),
	check("price_books_outside_rule_check", sql`outside_rule = ANY (ARRAY['ALLOW_WARN'::text, 'DENY'::text])`),
	check("price_books_rounding_check", sql`rounding = ANY (ARRAY['NONE'::text, 'UNIT'::text, 'TEN'::text, 'HUNDRED'::text, 'THOUSAND'::text, 'TEN_THOUSAND'::text])`),
	check("price_books_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const customers = pgTable("customers", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	name: text().notNull(),
	phone: text(),
	subPhone: text("sub_phone"),
	email: text(),
	address: text(),
	area: text(),
	ward: text(),
	birthDate: date("birth_date"),
	gender: text(),
	type: text().default('PERSON').notNull(),
	organization: text(),
	taxCode: text("tax_code"),
	idNumber: text("id_number"),
	passport: text(),
	einvoiceInfo: jsonb("einvoice_info"),
	ownerUserId: uuid("owner_user_id"),
	debtLimit: numeric("debt_limit", { precision: 18, scale:  2 }),
	debtDaysLimit: integer("debt_days_limit"),
	clientUuid: uuid("client_uuid"),
	mergedIntoId: uuid("merged_into_id"),
	note: text(),
	status: text().default('ACTIVE').notNull(),
	deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'string' }),
	txid: xid8("txid").notNull(),
	facebook: text(),
}, (table) => [
	uniqueIndex("customers_branch_phone_uq").using("btree", table.branchId.asc().nullsLast().op("text_ops"), table.phone.asc().nullsLast().op("text_ops")).where(sql`((phone IS NOT NULL) AND (deleted_at IS NULL))`),
	uniqueIndex("customers_client_uuid_uq").using("btree", table.clientUuid.asc().nullsLast().op("uuid_ops")).where(sql`(client_uuid IS NOT NULL)`),
	index("customers_name_trgm").using("gin", sql`lower(name)`),
	index("customers_sync_idx").using("btree", table.branchId.asc().nullsLast().op("xid8_ops"), table.txid.asc().nullsLast().op("uuid_ops"), table.id.asc().nullsLast().op("uuid_ops")),
	index("customers_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "customers_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "customers_created_by_fkey"
		}),
	foreignKey({
			columns: [table.mergedIntoId],
			foreignColumns: [table.id],
			name: "customers_merged_into_id_fkey"
		}),
	foreignKey({
			columns: [table.ownerUserId],
			foreignColumns: [users.id],
			name: "customers_owner_user_id_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "customers_updated_by_fkey"
		}),
	unique("customers_code_key").on(table.code),
	check("customers_gender_check", sql`gender = ANY (ARRAY['MALE'::text, 'FEMALE'::text, 'OTHER'::text])`),
	check("customers_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
	check("customers_type_check", sql`type = ANY (ARRAY['PERSON'::text, 'ORGANIZATION'::text])`),
]);

export const priceBookScopes = pgTable("price_book_scopes", {
	id: uuid().primaryKey().notNull(),
	priceBookId: uuid("price_book_id").notNull(),
	scopeType: text("scope_type").notNull(),
	scopeId: uuid("scope_id").notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("price_book_scopes_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.priceBookId],
			foreignColumns: [priceBooks.id],
			name: "price_book_scopes_price_book_id_fkey"
		}),
	unique("price_book_scopes_price_book_id_scope_type_scope_id_key").on(table.priceBookId, table.scopeType, table.scopeId),
	check("price_book_scopes_scope_type_check", sql`scope_type = ANY (ARRAY['BRANCH'::text, 'CUSTOMER_GROUP'::text, 'USER'::text])`),
]);

export const priceHistory = pgTable("price_history", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "price_history_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	priceBookId: uuid("price_book_id"),
	productId: uuid("product_id").notNull(),
	oldPrice: numeric("old_price", { precision: 18, scale:  4 }),
	newPrice: numeric("new_price", { precision: 18, scale:  4 }).notNull(),
	changedBy: uuid("changed_by").notNull(),
	changedAt: timestamp("changed_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("price_history_product_idx").using("btree", table.productId.asc().nullsLast().op("timestamptz_ops"), table.changedAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.changedBy],
			foreignColumns: [users.id],
			name: "price_history_changed_by_fkey"
		}),
	foreignKey({
			columns: [table.priceBookId],
			foreignColumns: [priceBooks.id],
			name: "price_history_price_book_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "price_history_product_id_fkey"
		}),
]);

export const productLots = pgTable("product_lots", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	productId: uuid("product_id").notNull(),
	lotName: text("lot_name").notNull(),
	expiryDate: date("expiry_date"),
}, (table) => [
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "product_lots_created_by_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "product_lots_product_id_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "product_lots_updated_by_fkey"
		}),
	unique("product_lots_product_id_lot_name_key").on(table.productId, table.lotName),
]);

export const productSerials = pgTable("product_serials", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	productId: uuid("product_id").notNull(),
	serial: text().notNull(),
	status: text().default('IN_STOCK').notNull(),
	warehouseId: uuid("warehouse_id"),
	lastDocType: text("last_doc_type"),
	lastDocId: uuid("last_doc_id"),
}, (table) => [
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "product_serials_created_by_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "product_serials_product_id_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "product_serials_updated_by_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "product_serials_warehouse_id_fkey"
		}),
	unique("product_serials_product_id_serial_key").on(table.productId, table.serial),
	check("product_serials_status_check", sql`status = ANY (ARRAY['IN_STOCK'::text, 'IN_TRANSIT'::text, 'SOLD'::text, 'RETURNED_TO_SUPPLIER'::text, 'DISPOSED'::text, 'LOST'::text])`),
]);

export const customerGroups = pgTable("customer_groups", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	name: text().notNull(),
	discount: numeric({ precision: 18, scale:  2 }),
	discountRatio: numeric("discount_ratio", { precision: 9, scale:  4 }),
	ownerUserId: uuid("owner_user_id"),
	autoUpdate: boolean("auto_update").default(false).notNull(),
	conditions: jsonb(),
	branchScope: uuid("branch_scope").array(),
	note: text(),
	deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'string' }),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("customer_groups_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "customer_groups_created_by_fkey"
		}),
	foreignKey({
			columns: [table.ownerUserId],
			foreignColumns: [users.id],
			name: "customer_groups_owner_user_id_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "customer_groups_updated_by_fkey"
		}),
	unique("customer_groups_name_key").on(table.name),
	check("customer_groups_check", sql`(discount IS NULL) OR (discount_ratio IS NULL)`),
]);

export const supplierGroups = pgTable("supplier_groups", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	name: text().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "supplier_groups_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "supplier_groups_updated_by_fkey"
		}),
	unique("supplier_groups_name_key").on(table.name),
]);

export const suppliers = pgTable("suppliers", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	name: text().notNull(),
	phone: text(),
	email: text(),
	address: text(),
	area: text(),
	ward: text(),
	organization: text(),
	taxCode: text("tax_code"),
	contactName: text("contact_name"),
	groupId: uuid("group_id"),
	paymentTermsDays: integer("payment_terms_days"),
	note: text(),
	status: text().default('ACTIVE').notNull(),
	deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("suppliers_branch_phone_uq").using("btree", table.branchId.asc().nullsLast().op("text_ops"), table.phone.asc().nullsLast().op("text_ops")).where(sql`((phone IS NOT NULL) AND (deleted_at IS NULL))`),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "suppliers_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "suppliers_created_by_fkey"
		}),
	foreignKey({
			columns: [table.groupId],
			foreignColumns: [supplierGroups.id],
			name: "suppliers_group_id_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "suppliers_updated_by_fkey"
		}),
	unique("suppliers_code_key").on(table.code),
	check("suppliers_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const cashFunds = pgTable("cash_funds", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	type: text().notNull(),
	branchId: uuid("branch_id"),
	name: text().notNull(),
	bankName: text("bank_name"),
	accountNumber: text("account_number"),
	accountName: text("account_name"),
	qrNotifyRegistered: boolean("qr_notify_registered").default(false).notNull(),
	status: text().default('ACTIVE').notNull(),
	txid: xid8("txid").notNull(),
	allBranches: boolean("all_branches").default(false).notNull(),
	restrictUsers: boolean("restrict_users").default(false).notNull(),
	note: text(),
}, (table) => [
	uniqueIndex("cash_funds_cash_branch_uq").using("btree", table.branchId.asc().nullsLast().op("uuid_ops")).where(sql`(type = 'CASH'::text)`),
	index("cash_funds_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "cash_funds_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "cash_funds_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "cash_funds_updated_by_fkey"
		}),
	check("cash_funds_check", sql`(type = 'CASH'::text) = (branch_id IS NOT NULL)`),
	check("cash_funds_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
	check("cash_funds_type_check", sql`type = ANY (ARRAY['CASH'::text, 'BANK'::text, 'WALLET'::text])`),
]);

export const cashVoucherTypes = pgTable("cash_voucher_types", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	name: text().notNull(),
	direction: text().notNull(),
	systemCode: text("system_code"),
	defaultBusinessResult: boolean("default_business_result").default(false).notNull(),
	status: text().default('ACTIVE').notNull(),
}, (table) => [
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "cash_voucher_types_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "cash_voucher_types_updated_by_fkey"
		}),
	unique("cash_voucher_types_system_code_key").on(table.systemCode),
	check("cash_voucher_types_direction_check", sql`direction = ANY (ARRAY['IN'::text, 'OUT'::text])`),
	check("cash_voucher_types_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const saleChannels = pgTable("sale_channels", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	name: text().notNull(),
	isDefault: boolean("is_default").default(false).notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("sale_channels_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "sale_channels_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "sale_channels_updated_by_fkey"
		}),
	unique("sale_channels_name_key").on(table.name),
]);

export const shifts = pgTable("shifts", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	userId: uuid("user_id").notNull(),
	deviceId: uuid("device_id"),
	status: text().default('OPEN').notNull(),
	openedAt: timestamp("opened_at", { withTimezone: true, mode: 'string' }).notNull(),
	closedAt: timestamp("closed_at", { withTimezone: true, mode: 'string' }),
	openingCash: numeric("opening_cash", { precision: 18, scale:  2 }).default('0').notNull(),
	expectedCash: numeric("expected_cash", { precision: 18, scale:  2 }),
	actualCash: numeric("actual_cash", { precision: 18, scale:  2 }),
	difference: numeric({ precision: 18, scale:  2 }),
	differenceReason: text("difference_reason"),
	note: text(),
	confirmedBy: uuid("confirmed_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("shifts_open_uq").using("btree", table.userId.asc().nullsLast().op("uuid_ops"), table.branchId.asc().nullsLast().op("uuid_ops")).where(sql`(status = 'OPEN'::text)`),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "shifts_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.confirmedBy],
			foreignColumns: [users.id],
			name: "shifts_confirmed_by_fkey"
		}),
	foreignKey({
			columns: [table.deviceId],
			foreignColumns: [devices.id],
			name: "shifts_device_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "shifts_user_id_fkey"
		}),
	unique("shifts_code_key").on(table.code),
	check("shifts_status_check", sql`status = ANY (ARRAY['OPEN'::text, 'CLOSED'::text])`),
]);

export const cashDocs = pgTable("cash_docs", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	status: text().notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	note: text(),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
	docType: text("doc_type").notNull(),
	fundId: uuid("fund_id").notNull(),
	voucherTypeId: uuid("voucher_type_id").notNull(),
	method: text().default('CASH').notNull(),
	amount: numeric({ precision: 18, scale:  2 }).notNull(),
	partnerType: text("partner_type"),
	partnerId: uuid("partner_id"),
	payerPayeeName: text("payer_payee_name"),
	businessResult: boolean("business_result").default(false).notNull(),
	allocationMode: text("allocation_mode").default('NONE').notNull(),
	linkedDocId: uuid("linked_doc_id"),
	shiftId: uuid("shift_id"),
}, (table) => [
	index("cash_docs_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "cash_docs_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "cash_docs_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "cash_docs_created_by_fkey"
		}),
	foreignKey({
			columns: [table.fundId],
			foreignColumns: [cashFunds.id],
			name: "cash_docs_fund_id_fkey"
		}),
	foreignKey({
			columns: [table.linkedDocId],
			foreignColumns: [table.id],
			name: "cash_docs_linked_doc_id_fkey"
		}),
	foreignKey({
			columns: [table.shiftId],
			foreignColumns: [shifts.id],
			name: "cash_docs_shift_id_fkey"
		}),
	foreignKey({
			columns: [table.voucherTypeId],
			foreignColumns: [cashVoucherTypes.id],
			name: "cash_docs_voucher_type_id_fkey"
		}),
	unique("cash_docs_code_key").on(table.code),
	unique("cash_docs_client_uuid_key").on(table.clientUuid),
	check("cash_docs_allocation_mode_check", sql`allocation_mode = ANY (ARRAY['NONE'::text, 'AUTO_OLDEST'::text, 'MANUAL'::text])`),
	check("cash_docs_amount_check", sql`(amount > (0)::numeric) AND (amount = trunc(amount))`),
	check("cash_docs_doc_type_check", sql`doc_type = ANY (ARRAY['PT'::text, 'PC'::text])`),
	check("cash_docs_method_check", sql`method = ANY (ARRAY['CASH'::text, 'BANK_TRANSFER'::text, 'CARD'::text, 'WALLET'::text, 'QR'::text])`),
	check("cash_docs_partner_type_check", sql`partner_type = ANY (ARRAY['CUSTOMER'::text, 'SUPPLIER'::text, 'USER'::text, 'DELIVERY'::text, 'OTHER'::text])`),
	check("cash_docs_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("cash_docs_status_check", sql`status = ANY (ARRAY['COMPLETED'::text, 'CANCELLED'::text])`),
]);

export const cashDocAllocations = pgTable("cash_doc_allocations", {
	id: uuid().primaryKey().notNull(),
	cashDocId: uuid("cash_doc_id").notNull(),
	targetDocType: text("target_doc_type").notNull(),
	targetDocId: uuid("target_doc_id").notNull(),
	amount: numeric({ precision: 18, scale:  2 }).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.cashDocId],
			foreignColumns: [cashDocs.id],
			name: "cash_doc_allocations_cash_doc_id_fkey"
		}),
	check("cash_doc_allocations_amount_check", sql`amount > (0)::numeric`),
]);

export const paymentDiscounts = pgTable("payment_discounts", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	status: text().notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	note: text(),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
	partnerType: text("partner_type").notNull(),
	partnerId: uuid("partner_id").notNull(),
	amount: numeric({ precision: 18, scale:  2 }).notNull(),
	allocationMode: text("allocation_mode").default('NONE').notNull(),
}, (table) => [
	index("payment_discounts_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "payment_discounts_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "payment_discounts_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "payment_discounts_created_by_fkey"
		}),
	unique("payment_discounts_code_key").on(table.code),
	unique("payment_discounts_client_uuid_key").on(table.clientUuid),
	check("payment_discounts_allocation_mode_check", sql`allocation_mode = ANY (ARRAY['NONE'::text, 'AUTO_OLDEST'::text, 'MANUAL'::text])`),
	check("payment_discounts_amount_check", sql`amount > (0)::numeric`),
	check("payment_discounts_partner_type_check", sql`partner_type = ANY (ARRAY['CUSTOMER'::text, 'SUPPLIER'::text])`),
	check("payment_discounts_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("payment_discounts_status_check", sql`status = ANY (ARRAY['COMPLETED'::text, 'CANCELLED'::text])`),
]);

export const purchaseCostTypes = pgTable("purchase_cost_types", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	code: text().notNull(),
	name: text().notNull(),
	kind: text().notNull(),
	value: numeric({ precision: 18, scale:  2 }),
	valueRatio: numeric("value_ratio", { precision: 9, scale:  4 }),
	autoApply: boolean("auto_apply").default(false).notNull(),
	refundable: boolean().default(false).notNull(),
	status: text().default('ACTIVE').notNull(),
	sortOrder: integer("sort_order").default(0).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "purchase_cost_types_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "purchase_cost_types_updated_by_fkey"
		}),
	unique("purchase_cost_types_code_key").on(table.code),
	check("purchase_cost_types_check", sql`(value IS NULL) <> (value_ratio IS NULL)`),
	check("purchase_cost_types_kind_check", sql`kind = ANY (ARRAY['SUPPLIER'::text, 'OTHER'::text])`),
	check("purchase_cost_types_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const purchaseReceiptCosts = pgTable("purchase_receipt_costs", {
	id: uuid().primaryKey().notNull(),
	receiptId: uuid("receipt_id").notNull(),
	costTypeId: uuid("cost_type_id").notNull(),
	value: numeric({ precision: 18, scale:  2 }).notNull(),
	valueRatio: numeric("value_ratio", { precision: 9, scale:  4 }),
	isSupplierExpense: boolean("is_supplier_expense").notNull(),
	refundable: boolean().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.costTypeId],
			foreignColumns: [purchaseCostTypes.id],
			name: "purchase_receipt_costs_cost_type_id_fkey"
		}),
	foreignKey({
			columns: [table.receiptId],
			foreignColumns: [purchaseReceipts.id],
			name: "purchase_receipt_costs_receipt_id_fkey"
		}),
]);

export const purchaseReceipts = pgTable("purchase_receipts", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	status: text().notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	note: text(),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
	warehouseId: uuid("warehouse_id").notNull(),
	supplierId: uuid("supplier_id"),
	purchaseOrderId: uuid("purchase_order_id"),
	versionNo: integer("version_no").default(1).notNull(),
	totalGoods: numeric("total_goods", { precision: 18, scale:  2 }).default('0').notNull(),
	discount: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	discountRatio: numeric("discount_ratio", { precision: 9, scale:  4 }),
	supplierCosts: numeric("supplier_costs", { precision: 18, scale:  2 }).default('0').notNull(),
	otherCosts: numeric("other_costs", { precision: 18, scale:  2 }).default('0').notNull(),
	totalPayable: numeric("total_payable", { precision: 18, scale:  2 }).default('0').notNull(),
	paid: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	debt: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	paidFundId: uuid("paid_fund_id"),
	paidMethod: text("paid_method"),
	receivedBy: uuid("received_by"),
	supplierInvoiceNo: text("supplier_invoice_no"),
}, (table) => [
	index("purchase_receipts_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("uuid_ops")),
	index("purchase_receipts_purchase_order_idx").using("btree", table.purchaseOrderId.asc().nullsLast().op("uuid_ops")).where(sql`(purchase_order_id IS NOT NULL)`),
	index("purchase_receipts_supplier_idx").using("btree", table.supplierId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.asc().nullsLast().op("timestamptz_ops")),
	index("purchase_receipts_supplier_invoice_idx").using("btree", table.supplierInvoiceNo.asc().nullsLast().op("text_ops")).where(sql`(supplier_invoice_no IS NOT NULL)`),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "purchase_receipts_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "purchase_receipts_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "purchase_receipts_created_by_fkey"
		}),
	foreignKey({
			columns: [table.paidFundId],
			foreignColumns: [cashFunds.id],
			name: "purchase_receipts_paid_fund_id_fkey"
		}),
	foreignKey({
			columns: [table.purchaseOrderId],
			foreignColumns: [purchaseOrders.id],
			name: "purchase_receipts_purchase_order_id_fkey"
		}),
	foreignKey({
			columns: [table.receivedBy],
			foreignColumns: [users.id],
			name: "purchase_receipts_received_by_fkey"
		}),
	foreignKey({
			columns: [table.supplierId],
			foreignColumns: [suppliers.id],
			name: "purchase_receipts_supplier_id_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "purchase_receipts_warehouse_id_fkey"
		}),
	unique("purchase_receipts_code_key").on(table.code),
	unique("purchase_receipts_client_uuid_key").on(table.clientUuid),
	check("purchase_receipts_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("purchase_receipts_status_check", sql`status = ANY (ARRAY['DRAFT'::text, 'COMPLETED'::text, 'CANCELLED'::text])`),
]);

export const debtAdjustments = pgTable("debt_adjustments", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	status: text().notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	note: text(),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
	partnerType: text("partner_type").notNull(),
	partnerId: uuid("partner_id").notNull(),
	newDebt: numeric("new_debt", { precision: 18, scale:  2 }).notNull(),
	delta: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	debtSince: date("debt_since"),
}, (table) => [
	index("debt_adjustments_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "debt_adjustments_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "debt_adjustments_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "debt_adjustments_created_by_fkey"
		}),
	unique("debt_adjustments_code_key").on(table.code),
	unique("debt_adjustments_client_uuid_key").on(table.clientUuid),
	check("debt_adjustments_partner_type_check", sql`partner_type = ANY (ARRAY['CUSTOMER'::text, 'SUPPLIER'::text])`),
	check("debt_adjustments_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("debt_adjustments_status_check", sql`status = ANY (ARRAY['COMPLETED'::text, 'CANCELLED'::text])`),
]);

export const purchaseReceiptLines = pgTable("purchase_receipt_lines", {
	id: uuid().primaryKey().notNull(),
	receiptId: uuid("receipt_id").notNull(),
	lineNo: integer("line_no").notNull(),
	productId: uuid("product_id").notNull(),
	baseProductId: uuid("base_product_id").notNull(),
	conversionValue: numeric("conversion_value", { precision: 18, scale:  4 }).notNull(),
	qty: numeric({ precision: 18, scale:  4 }).notNull(),
	baseQty: numeric("base_qty", { precision: 18, scale:  4 }).notNull(),
	note: text(),
	unitPrice: numeric("unit_price", { precision: 18, scale:  4 }).default('0').notNull(),
	lineAmount: numeric("line_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	lineDiscount: numeric("line_discount", { precision: 18, scale:  2 }).default('0').notNull(),
	lineDiscountRatio: numeric("line_discount_ratio", { precision: 9, scale:  4 }),
	allocatedDiscount: numeric("allocated_discount", { precision: 18, scale:  2 }).default('0').notNull(),
	allocatedCost: numeric("allocated_cost", { precision: 18, scale:  2 }).default('0').notNull(),
	stockValue: numeric("stock_value", { precision: 20, scale:  4 }).default('0').notNull(),
	unitCostIn: numeric("unit_cost_in", { precision: 18, scale:  6 }).default('0').notNull(),
	lotId: uuid("lot_id"),
	qtyReturned: numeric("qty_returned", { precision: 18, scale:  4 }).default('0').notNull(),
	serials: text().array(),
}, (table) => [
	foreignKey({
			columns: [table.baseProductId],
			foreignColumns: [products.id],
			name: "purchase_receipt_lines_base_product_id_fkey"
		}),
	foreignKey({
			columns: [table.lotId],
			foreignColumns: [productLots.id],
			name: "purchase_receipt_lines_lot_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "purchase_receipt_lines_product_id_fkey"
		}),
	foreignKey({
			columns: [table.receiptId],
			foreignColumns: [purchaseReceipts.id],
			name: "purchase_receipt_lines_receipt_id_fkey"
		}),
	unique("purchase_receipt_lines_receipt_id_line_no_key").on(table.receiptId, table.lineNo),
	check("purchase_receipt_lines_conversion_value_check", sql`conversion_value > (0)::numeric`),
	check("purchase_receipt_lines_qty_check", sql`qty > (0)::numeric`),
]);

export const purchaseReceiptVersions = pgTable("purchase_receipt_versions", {
	id: uuid().primaryKey().notNull(),
	receiptId: uuid("receipt_id").notNull(),
	versionNo: integer("version_no").notNull(),
	snapshot: jsonb().notNull(),
	replacedAt: timestamp("replaced_at", { withTimezone: true, mode: 'string' }).notNull(),
	replacedBy: uuid("replaced_by").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.receiptId],
			foreignColumns: [purchaseReceipts.id],
			name: "purchase_receipt_versions_receipt_id_fkey"
		}),
	foreignKey({
			columns: [table.replacedBy],
			foreignColumns: [users.id],
			name: "purchase_receipt_versions_replaced_by_fkey"
		}),
	unique("purchase_receipt_versions_receipt_id_version_no_key").on(table.receiptId, table.versionNo),
]);

export const purchaseReturns = pgTable("purchase_returns", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	status: text().notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	note: text(),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
	warehouseId: uuid("warehouse_id").notNull(),
	purchaseReceiptId: uuid("purchase_receipt_id"),
	supplierId: uuid("supplier_id"),
	totalReturn: numeric("total_return", { precision: 18, scale:  2 }).default('0').notNull(),
	refundableCosts: numeric("refundable_costs", { precision: 18, scale:  2 }).default('0').notNull(),
	supplierPaid: numeric("supplier_paid", { precision: 18, scale:  2 }).default('0').notNull(),
	paidFundId: uuid("paid_fund_id"),
	paidMethod: text("paid_method"),
	debtChange: numeric("debt_change", { precision: 18, scale:  2 }).default('0').notNull(),
	returnedBy: uuid("returned_by"),
}, (table) => [
	index("purchase_returns_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "purchase_returns_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "purchase_returns_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "purchase_returns_created_by_fkey"
		}),
	foreignKey({
			columns: [table.paidFundId],
			foreignColumns: [cashFunds.id],
			name: "purchase_returns_paid_fund_id_fkey"
		}),
	foreignKey({
			columns: [table.purchaseReceiptId],
			foreignColumns: [purchaseReceipts.id],
			name: "purchase_returns_purchase_receipt_id_fkey"
		}),
	foreignKey({
			columns: [table.returnedBy],
			foreignColumns: [users.id],
			name: "purchase_returns_returned_by_fkey"
		}),
	foreignKey({
			columns: [table.supplierId],
			foreignColumns: [suppliers.id],
			name: "purchase_returns_supplier_id_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "purchase_returns_warehouse_id_fkey"
		}),
	unique("purchase_returns_code_key").on(table.code),
	unique("purchase_returns_client_uuid_key").on(table.clientUuid),
	check("purchase_returns_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("purchase_returns_status_check", sql`status = ANY (ARRAY['DRAFT'::text, 'COMPLETED'::text, 'CANCELLED'::text])`),
]);

export const purchaseReturnLines = pgTable("purchase_return_lines", {
	id: uuid().primaryKey().notNull(),
	returnId: uuid("return_id").notNull(),
	lineNo: integer("line_no").notNull(),
	productId: uuid("product_id").notNull(),
	baseProductId: uuid("base_product_id").notNull(),
	conversionValue: numeric("conversion_value", { precision: 18, scale:  4 }).notNull(),
	qty: numeric({ precision: 18, scale:  4 }).notNull(),
	baseQty: numeric("base_qty", { precision: 18, scale:  4 }).notNull(),
	note: text(),
	purchaseReceiptLineId: uuid("purchase_receipt_line_id"),
	returnPrice: numeric("return_price", { precision: 18, scale:  4 }).default('0').notNull(),
	returnValue: numeric("return_value", { precision: 18, scale:  2 }).default('0').notNull(),
	lotId: uuid("lot_id"),
	unitCost: numeric("unit_cost", { precision: 18, scale:  6 }).default('0').notNull(),
	valueChange: numeric("value_change", { precision: 20, scale:  4 }).default('0').notNull(),
	costAdjustment: numeric("cost_adjustment", { precision: 20, scale:  4 }).default('0').notNull(),
}, (table) => [
	foreignKey({
			columns: [table.baseProductId],
			foreignColumns: [products.id],
			name: "purchase_return_lines_base_product_id_fkey"
		}),
	foreignKey({
			columns: [table.lotId],
			foreignColumns: [productLots.id],
			name: "purchase_return_lines_lot_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "purchase_return_lines_product_id_fkey"
		}),
	foreignKey({
			columns: [table.purchaseReceiptLineId],
			foreignColumns: [purchaseReceiptLines.id],
			name: "purchase_return_lines_purchase_receipt_line_id_fkey"
		}),
	foreignKey({
			columns: [table.returnId],
			foreignColumns: [purchaseReturns.id],
			name: "purchase_return_lines_return_id_fkey"
		}),
	unique("purchase_return_lines_return_id_line_no_key").on(table.returnId, table.lineNo),
	check("purchase_return_lines_conversion_value_check", sql`conversion_value > (0)::numeric`),
	check("purchase_return_lines_qty_check", sql`qty > (0)::numeric`),
]);

export const surchargeTypes = pgTable("surcharge_types", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	code: text().notNull(),
	name: text().notNull(),
	value: numeric({ precision: 18, scale:  2 }),
	valueRatio: numeric("value_ratio", { precision: 9, scale:  4 }),
	autoApply: boolean("auto_apply").default(false).notNull(),
	refundable: boolean().default(false).notNull(),
	branchScope: uuid("branch_scope").array(),
	status: text().default('ACTIVE').notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("surcharge_types_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "surcharge_types_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "surcharge_types_updated_by_fkey"
		}),
	unique("surcharge_types_code_key").on(table.code),
	check("surcharge_types_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const invoices = pgTable("invoices", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	status: text().notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	note: text(),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
	docType: text("doc_type").default('HD').notNull(),
	warehouseId: uuid("warehouse_id").notNull(),
	customerId: uuid("customer_id"),
	soldBy: uuid("sold_by").notNull(),
	cashierId: uuid("cashier_id").notNull(),
	priceBookId: uuid("price_book_id"),
	orderId: uuid("order_id"),
	shiftId: uuid("shift_id"),
	saleChannelId: uuid("sale_channel_id"),
	deviceId: uuid("device_id"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	deviceSeq: bigint("device_seq", { mode: "number" }),
	deviceSoldAt: timestamp("device_sold_at", { withTimezone: true, mode: 'string' }),
	syncedAt: timestamp("synced_at", { withTimezone: true, mode: 'string' }),
	catalogTxid: xid8("catalog_txid"),
	clockSuspect: boolean("clock_suspect").default(false).notNull(),
	taxMode: text("tax_mode").default('NONE').notNull(),
	isTaxInclusive: boolean("is_tax_inclusive").default(false).notNull(),
	totalGoods: numeric("total_goods", { precision: 18, scale:  2 }).default('0').notNull(),
	lineDiscountTotal: numeric("line_discount_total", { precision: 18, scale:  2 }).default('0').notNull(),
	discount: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	discountRatio: numeric("discount_ratio", { precision: 9, scale:  4 }),
	preTaxTotal: numeric("pre_tax_total", { precision: 18, scale:  2 }).default('0').notNull(),
	vatTotal: numeric("vat_total", { precision: 18, scale:  2 }).default('0').notNull(),
	grossTotal: numeric("gross_total", { precision: 18, scale:  2 }).default('0').notNull(),
	surchargeTotal: numeric("surcharge_total", { precision: 18, scale:  2 }).default('0').notNull(),
	total: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	paid: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	debt: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	customerGiven: numeric("customer_given", { precision: 18, scale:  2 }),
	changeAmount: numeric("change_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	cashRounding: numeric("cash_rounding", { precision: 18, scale:  2 }).default('0').notNull(),
	pointsEarned: numeric("points_earned", { precision: 18, scale:  2 }).default('0').notNull(),
	pointsUsed: numeric("points_used", { precision: 18, scale:  2 }).default('0').notNull(),
	eInvoiceStatus: text("e_invoice_status").default('NONE').notNull(),
	editedFromCode: text("edited_from_code"),
	promotionId: uuid("promotion_id"),
}, (table) => [
	index("invoices_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("uuid_ops")),
	index("invoices_customer_idx").using("btree", table.customerId.asc().nullsLast().op("uuid_ops"), table.txnTime.asc().nullsLast().op("timestamptz_ops")),
	uniqueIndex("invoices_device_seq_uq").using("btree", table.deviceId.asc().nullsLast().op("int8_ops"), table.deviceSeq.asc().nullsLast().op("int8_ops")).where(sql`(doc_type = 'HDO'::text)`),
	index("invoices_order_idx").using("btree", table.orderId.asc().nullsLast().op("uuid_ops")).where(sql`(order_id IS NOT NULL)`),
	index("invoices_seller_idx").using("btree", table.soldBy.asc().nullsLast().op("uuid_ops"), table.txnTime.asc().nullsLast().op("uuid_ops")),
	index("invoices_shift_idx").using("btree", table.shiftId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "invoices_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "invoices_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.cashierId],
			foreignColumns: [users.id],
			name: "invoices_cashier_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "invoices_created_by_fkey"
		}),
	foreignKey({
			columns: [table.customerId],
			foreignColumns: [customers.id],
			name: "invoices_customer_id_fkey"
		}),
	foreignKey({
			columns: [table.deviceId],
			foreignColumns: [devices.id],
			name: "invoices_device_id_fkey"
		}),
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "invoices_order_fk"
		}),
	foreignKey({
			columns: [table.priceBookId],
			foreignColumns: [priceBooks.id],
			name: "invoices_price_book_id_fkey"
		}),
	foreignKey({
			columns: [table.promotionId],
			foreignColumns: [promotions.id],
			name: "invoices_promotion_id_fkey"
		}),
	foreignKey({
			columns: [table.replacedByDocId],
			foreignColumns: [table.id],
			name: "invoices_replaced_by_doc_id_fkey"
		}),
	foreignKey({
			columns: [table.replacesDocId],
			foreignColumns: [table.id],
			name: "invoices_replaces_doc_id_fkey"
		}),
	foreignKey({
			columns: [table.saleChannelId],
			foreignColumns: [saleChannels.id],
			name: "invoices_sale_channel_id_fkey"
		}),
	foreignKey({
			columns: [table.shiftId],
			foreignColumns: [shifts.id],
			name: "invoices_shift_id_fkey"
		}),
	foreignKey({
			columns: [table.soldBy],
			foreignColumns: [users.id],
			name: "invoices_sold_by_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "invoices_warehouse_id_fkey"
		}),
	unique("invoices_code_key").on(table.code),
	unique("invoices_client_uuid_key").on(table.clientUuid),
	check("invoices_check", sql`(customer_id IS NOT NULL) OR (debt = (0)::numeric)`),
	check("invoices_check1", sql`(pre_tax_total + vat_total) = gross_total`),
	check("invoices_doc_type_check", sql`doc_type = ANY (ARRAY['HD'::text, 'HDO'::text])`),
	check("invoices_e_invoice_status_check", sql`e_invoice_status = ANY (ARRAY['NONE'::text, 'DRAFT'::text, 'PROCESSING'::text, 'ISSUED'::text, 'SENT'::text, 'ACCEPTED'::text, 'REJECTED'::text, 'ERROR'::text])`),
	check("invoices_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("invoices_status_check", sql`status = ANY (ARRAY['COMPLETED'::text, 'PROCESSING'::text, 'FAILED_DELIVERY'::text, 'CANCELLED'::text])`),
	check("invoices_tax_mode_check", sql`tax_mode = ANY (ARRAY['INCLUSIVE'::text, 'EXCLUSIVE'::text, 'NONE'::text])`),
]);

export const invoiceLines = pgTable("invoice_lines", {
	id: uuid().primaryKey().notNull(),
	invoiceId: uuid("invoice_id").notNull(),
	lineNo: integer("line_no").notNull(),
	productId: uuid("product_id").notNull(),
	baseProductId: uuid("base_product_id").notNull(),
	conversionValue: numeric("conversion_value", { precision: 18, scale:  4 }).notNull(),
	qty: numeric({ precision: 18, scale:  4 }).notNull(),
	baseQty: numeric("base_qty", { precision: 18, scale:  4 }).notNull(),
	note: text(),
	basePrice: numeric("base_price", { precision: 18, scale:  4 }).default('0').notNull(),
	unitPrice: numeric("unit_price", { precision: 18, scale:  4 }).default('0').notNull(),
	lineAmount: numeric("line_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	lineDiscount: numeric("line_discount", { precision: 18, scale:  2 }).default('0').notNull(),
	lineDiscountRatio: numeric("line_discount_ratio", { precision: 9, scale:  4 }),
	allocatedDocDiscount: numeric("allocated_doc_discount", { precision: 18, scale:  2 }).default('0').notNull(),
	netAmount: numeric("net_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	vatRate: numeric("vat_rate", { precision: 9, scale:  4 }).default('0').notNull(),
	preTaxAmount: numeric("pre_tax_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	vatAmount: numeric("vat_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	grossAmount: numeric("gross_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	netUnitPrice: numeric("net_unit_price", { precision: 18, scale:  6 }).default('0').notNull(),
	pointsEarned: numeric("points_earned", { precision: 18, scale:  2 }).default('0').notNull(),
	promotionId: uuid("promotion_id"),
	warrantyMonths: integer("warranty_months"),
	lotId: uuid("lot_id"),
	unitCost: numeric("unit_cost", { precision: 18, scale:  6 }).default('0').notNull(),
	costAmount: numeric("cost_amount", { precision: 20, scale:  4 }).default('0').notNull(),
	qtyReturned: numeric("qty_returned", { precision: 18, scale:  4 }).default('0').notNull(),
	refundedGross: numeric("refunded_gross", { precision: 18, scale:  2 }).default('0').notNull(),
	refundedPreTax: numeric("refunded_pre_tax", { precision: 18, scale:  2 }).default('0').notNull(),
	refundedVat: numeric("refunded_vat", { precision: 18, scale:  2 }).default('0').notNull(),
	refundedPoints: numeric("refunded_points", { precision: 18, scale:  2 }).default('0').notNull(),
}, (table) => [
	foreignKey({
			columns: [table.baseProductId],
			foreignColumns: [products.id],
			name: "invoice_lines_base_product_id_fkey"
		}),
	foreignKey({
			columns: [table.invoiceId],
			foreignColumns: [invoices.id],
			name: "invoice_lines_invoice_id_fkey"
		}),
	foreignKey({
			columns: [table.lotId],
			foreignColumns: [productLots.id],
			name: "invoice_lines_lot_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "invoice_lines_product_id_fkey"
		}),
	unique("invoice_lines_invoice_id_line_no_key").on(table.invoiceId, table.lineNo),
	check("invoice_lines_check", sql`(pre_tax_amount + vat_amount) = gross_amount`),
	check("invoice_lines_check1", sql`qty_returned <= qty`),
	check("invoice_lines_conversion_value_check", sql`conversion_value > (0)::numeric`),
	check("invoice_lines_line_amount_check", sql`line_amount >= (0)::numeric`),
	check("invoice_lines_qty_check", sql`qty > (0)::numeric`),
]);

export const invoicePayments = pgTable("invoice_payments", {
	id: uuid().primaryKey().notNull(),
	invoiceId: uuid("invoice_id").notNull(),
	method: text().notNull(),
	amount: numeric({ precision: 18, scale:  2 }).notNull(),
	fundId: uuid("fund_id"),
	bankRef: text("bank_ref"),
	cashVoucherId: uuid("cash_voucher_id"),
	voucherId: uuid("voucher_id"),
}, (table) => [
	foreignKey({
			columns: [table.fundId],
			foreignColumns: [cashFunds.id],
			name: "invoice_payments_fund_id_fkey"
		}),
	foreignKey({
			columns: [table.invoiceId],
			foreignColumns: [invoices.id],
			name: "invoice_payments_invoice_id_fkey"
		}),
	foreignKey({
			columns: [table.voucherId],
			foreignColumns: [vouchers.id],
			name: "invoice_payments_voucher_id_fkey"
		}),
	check("invoice_payments_amount_check", sql`amount > (0)::numeric`),
	check("invoice_payments_method_check", sql`method = ANY (ARRAY['CASH'::text, 'BANK_TRANSFER'::text, 'CARD'::text, 'WALLET'::text, 'QR'::text, 'POINTS'::text, 'VOUCHER'::text, 'COUPON'::text, 'DEPOSIT'::text])`),
]);

export const invoiceLineComponents = pgTable("invoice_line_components", {
	id: uuid().primaryKey().notNull(),
	invoiceLineId: uuid("invoice_line_id").notNull(),
	componentProductId: uuid("component_product_id").notNull(),
	qtyPerCombo: numeric("qty_per_combo", { precision: 18, scale:  4 }).notNull(),
	qtyBase: numeric("qty_base", { precision: 18, scale:  4 }).notNull(),
	allocatedAmount: numeric("allocated_amount", { precision: 18, scale:  2 }).notNull(),
	unitCost: numeric("unit_cost", { precision: 18, scale:  6 }).default('0').notNull(),
	qtyReturned: numeric("qty_returned", { precision: 18, scale:  4 }).default('0').notNull(),
}, (table) => [
	foreignKey({
			columns: [table.componentProductId],
			foreignColumns: [products.id],
			name: "invoice_line_components_component_product_id_fkey"
		}),
	foreignKey({
			columns: [table.invoiceLineId],
			foreignColumns: [invoiceLines.id],
			name: "invoice_line_components_invoice_line_id_fkey"
		}),
	unique("invoice_line_components_invoice_line_id_component_product_i_key").on(table.invoiceLineId, table.componentProductId),
]);

export const invoiceSurcharges = pgTable("invoice_surcharges", {
	id: uuid().primaryKey().notNull(),
	invoiceId: uuid("invoice_id").notNull(),
	surchargeTypeId: uuid("surcharge_type_id").notNull(),
	amount: numeric({ precision: 18, scale:  2 }).notNull(),
	refundable: boolean().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.invoiceId],
			foreignColumns: [invoices.id],
			name: "invoice_surcharges_invoice_id_fkey"
		}),
	foreignKey({
			columns: [table.surchargeTypeId],
			foreignColumns: [surchargeTypes.id],
			name: "invoice_surcharges_surcharge_type_id_fkey"
		}),
]);

export const salesReturns = pgTable("sales_returns", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	status: text().notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	note: text(),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
	warehouseId: uuid("warehouse_id").notNull(),
	invoiceId: uuid("invoice_id"),
	type: text().notNull(),
	customerId: uuid("customer_id"),
	receivedBy: uuid("received_by"),
	shiftId: uuid("shift_id"),
	totalReturn: numeric("total_return", { precision: 18, scale:  2 }).default('0').notNull(),
	returnFee: numeric("return_fee", { precision: 18, scale:  2 }).default('0').notNull(),
	discount: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	surchargeRefund: numeric("surcharge_refund", { precision: 18, scale:  2 }).default('0').notNull(),
	refundAmount: numeric("refund_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	debtChange: numeric("debt_change", { precision: 18, scale:  2 }).default('0').notNull(),
	exchangeInvoiceId: uuid("exchange_invoice_id"),
	taxMode: text("tax_mode").default('NONE').notNull(),
	eInvoiceAdjustStatus: text("e_invoice_adjust_status").default('NONE').notNull(),
}, (table) => [
	index("sales_returns_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("uuid_ops")),
	index("sales_returns_invoice_idx").using("btree", table.invoiceId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "sales_returns_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "sales_returns_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "sales_returns_created_by_fkey"
		}),
	foreignKey({
			columns: [table.customerId],
			foreignColumns: [customers.id],
			name: "sales_returns_customer_id_fkey"
		}),
	foreignKey({
			columns: [table.exchangeInvoiceId],
			foreignColumns: [invoices.id],
			name: "sales_returns_exchange_invoice_id_fkey"
		}),
	foreignKey({
			columns: [table.invoiceId],
			foreignColumns: [invoices.id],
			name: "sales_returns_invoice_id_fkey"
		}),
	foreignKey({
			columns: [table.receivedBy],
			foreignColumns: [users.id],
			name: "sales_returns_received_by_fkey"
		}),
	foreignKey({
			columns: [table.shiftId],
			foreignColumns: [shifts.id],
			name: "sales_returns_shift_id_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "sales_returns_warehouse_id_fkey"
		}),
	unique("sales_returns_code_key").on(table.code),
	unique("sales_returns_client_uuid_key").on(table.clientUuid),
	check("sales_returns_check", sql`(customer_id IS NOT NULL) OR (debt_change = (0)::numeric)`),
	check("sales_returns_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("sales_returns_status_check", sql`status = ANY (ARRAY['PROCESSING'::text, 'COMPLETED'::text, 'CANCELLED'::text])`),
	check("sales_returns_tax_mode_check", sql`tax_mode = ANY (ARRAY['INCLUSIVE'::text, 'EXCLUSIVE'::text, 'NONE'::text])`),
	check("sales_returns_type_check", sql`type = ANY (ARRAY['BY_INVOICE'::text, 'QUICK'::text, 'EXCHANGE'::text, 'DELIVERY_RETURN'::text])`),
]);

export const salesReturnLines = pgTable("sales_return_lines", {
	id: uuid().primaryKey().notNull(),
	salesReturnId: uuid("sales_return_id").notNull(),
	lineNo: integer("line_no").notNull(),
	productId: uuid("product_id").notNull(),
	baseProductId: uuid("base_product_id").notNull(),
	conversionValue: numeric("conversion_value", { precision: 18, scale:  4 }).notNull(),
	qty: numeric({ precision: 18, scale:  4 }).notNull(),
	baseQty: numeric("base_qty", { precision: 18, scale:  4 }).notNull(),
	note: text(),
	invoiceLineId: uuid("invoice_line_id"),
	unitPrice: numeric("unit_price", { precision: 18, scale:  4 }).default('0').notNull(),
	refundGross: numeric("refund_gross", { precision: 18, scale:  2 }).default('0').notNull(),
	refundPreTax: numeric("refund_pre_tax", { precision: 18, scale:  2 }).default('0').notNull(),
	refundVat: numeric("refund_vat", { precision: 18, scale:  2 }).default('0').notNull(),
	vatRate: numeric("vat_rate", { precision: 9, scale:  4 }).default('0').notNull(),
	isFinalForLine: boolean("is_final_for_line").default(false).notNull(),
	pointsDeducted: numeric("points_deducted", { precision: 18, scale:  2 }).default('0').notNull(),
	lotId: uuid("lot_id"),
	unitCost: numeric("unit_cost", { precision: 18, scale:  6 }).default('0').notNull(),
}, (table) => [
	foreignKey({
			columns: [table.baseProductId],
			foreignColumns: [products.id],
			name: "sales_return_lines_base_product_id_fkey"
		}),
	foreignKey({
			columns: [table.invoiceLineId],
			foreignColumns: [invoiceLines.id],
			name: "sales_return_lines_invoice_line_id_fkey"
		}),
	foreignKey({
			columns: [table.lotId],
			foreignColumns: [productLots.id],
			name: "sales_return_lines_lot_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "sales_return_lines_product_id_fkey"
		}),
	foreignKey({
			columns: [table.salesReturnId],
			foreignColumns: [salesReturns.id],
			name: "sales_return_lines_sales_return_id_fkey"
		}),
	unique("sales_return_lines_sales_return_id_line_no_key").on(table.salesReturnId, table.lineNo),
	check("sales_return_lines_check", sql`(refund_pre_tax + refund_vat) = refund_gross`),
	check("sales_return_lines_conversion_value_check", sql`conversion_value > (0)::numeric`),
	check("sales_return_lines_qty_check", sql`qty > (0)::numeric`),
]);

export const salesReturnLineComponents = pgTable("sales_return_line_components", {
	id: uuid().primaryKey().notNull(),
	salesReturnLineId: uuid("sales_return_line_id").notNull(),
	invoiceLineComponentId: uuid("invoice_line_component_id").notNull(),
	componentProductId: uuid("component_product_id").notNull(),
	qtyBase: numeric("qty_base", { precision: 18, scale:  4 }).notNull(),
	refundAmount: numeric("refund_amount", { precision: 18, scale:  2 }).notNull(),
	unitCost: numeric("unit_cost", { precision: 18, scale:  6 }).default('0').notNull(),
}, (table) => [
	foreignKey({
			columns: [table.componentProductId],
			foreignColumns: [products.id],
			name: "sales_return_line_components_component_product_id_fkey"
		}),
	foreignKey({
			columns: [table.invoiceLineComponentId],
			foreignColumns: [invoiceLineComponents.id],
			name: "sales_return_line_components_invoice_line_component_id_fkey"
		}),
	foreignKey({
			columns: [table.salesReturnLineId],
			foreignColumns: [salesReturnLines.id],
			name: "sales_return_line_components_sales_return_line_id_fkey"
		}),
]);

export const stocktakeLines = pgTable("stocktake_lines", {
	id: uuid().primaryKey().notNull(),
	stocktakeId: uuid("stocktake_id").notNull(),
	lineNo: integer("line_no").notNull(),
	productId: uuid("product_id").notNull(),
	lotId: uuid("lot_id"),
	snapshotSystemQty: numeric("snapshot_system_qty", { precision: 18, scale:  4 }).default('0').notNull(),
	countedAt: timestamp("counted_at", { withTimezone: true, mode: 'string' }),
	countedBy: uuid("counted_by"),
	actualQty: numeric("actual_qty", { precision: 18, scale:  4 }),
	diffQty: numeric("diff_qty", { precision: 18, scale:  4 }).default('0').notNull(),
	currentQtyAtBalance: numeric("current_qty_at_balance", { precision: 18, scale:  4 }),
	hasInterleavedDocs: boolean("has_interleaved_docs").default(false).notNull(),
	unitCost: numeric("unit_cost", { precision: 18, scale:  6 }).default('0').notNull(),
	diffValue: numeric("diff_value", { precision: 20, scale:  4 }).default('0').notNull(),
	openingUnitCost: numeric("opening_unit_cost", { precision: 18, scale:  6 }),
}, (table) => [
	foreignKey({
			columns: [table.countedBy],
			foreignColumns: [users.id],
			name: "stocktake_lines_counted_by_fkey"
		}),
	foreignKey({
			columns: [table.lotId],
			foreignColumns: [productLots.id],
			name: "stocktake_lines_lot_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "stocktake_lines_product_id_fkey"
		}),
	foreignKey({
			columns: [table.stocktakeId],
			foreignColumns: [stocktakes.id],
			name: "stocktake_lines_stocktake_id_fkey"
		}),
	unique("stocktake_lines_stocktake_id_line_no_key").on(table.stocktakeId, table.lineNo),
	unique("stocktake_lines_stocktake_id_product_id_lot_id_key").on(table.stocktakeId, table.productId, table.lotId),
	check("stocktake_lines_opening_unit_cost_check", sql`(opening_unit_cost IS NULL) OR (opening_unit_cost >= (0)::numeric)`),
]);

export const stocktakes = pgTable("stocktakes", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	status: text().notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	note: text(),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
	warehouseId: uuid("warehouse_id").notNull(),
	balancedAt: timestamp("balanced_at", { withTimezone: true, mode: 'string' }),
	countedBy: uuid("counted_by"),
	countAll: boolean("count_all").default(false).notNull(),
	mergedFrom: uuid("merged_from").array(),
	totalActual: numeric("total_actual", { precision: 18, scale:  4 }).default('0').notNull(),
	totalIncrease: numeric("total_increase", { precision: 18, scale:  4 }).default('0').notNull(),
	totalDecrease: numeric("total_decrease", { precision: 18, scale:  4 }).default('0').notNull(),
	totalDiffValue: numeric("total_diff_value", { precision: 20, scale:  4 }).default('0').notNull(),
	isOpening: boolean("is_opening").default(false).notNull(),
	draftRev: integer("draft_rev").default(0).notNull(),
}, (table) => [
	index("stocktakes_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("uuid_ops")),
	index("stocktakes_warehouse_status_idx").using("btree", table.warehouseId.asc().nullsLast().op("text_ops"), table.status.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "stocktakes_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "stocktakes_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.countedBy],
			foreignColumns: [users.id],
			name: "stocktakes_counted_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "stocktakes_created_by_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "stocktakes_warehouse_id_fkey"
		}),
	unique("stocktakes_code_key").on(table.code),
	unique("stocktakes_client_uuid_key").on(table.clientUuid),
	check("stocktakes_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("stocktakes_status_check", sql`status = ANY (ARRAY['DRAFT'::text, 'COMPLETED'::text, 'CANCELLED'::text])`),
]);

export const salesReturnSurcharges = pgTable("sales_return_surcharges", {
	id: uuid().primaryKey().notNull(),
	salesReturnId: uuid("sales_return_id").notNull(),
	surchargeTypeId: uuid("surcharge_type_id").notNull(),
	amount: numeric({ precision: 18, scale:  2 }).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.salesReturnId],
			foreignColumns: [salesReturns.id],
			name: "sales_return_surcharges_sales_return_id_fkey"
		}),
	foreignKey({
			columns: [table.surchargeTypeId],
			foreignColumns: [surchargeTypes.id],
			name: "sales_return_surcharges_surcharge_type_id_fkey"
		}),
]);

export const disposalReasons = pgTable("disposal_reasons", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	name: text().notNull(),
	systemCode: text("system_code"),
}, (table) => [
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "disposal_reasons_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "disposal_reasons_updated_by_fkey"
		}),
	unique("disposal_reasons_name_key").on(table.name),
	unique("disposal_reasons_system_code_key").on(table.systemCode),
]);

export const disposals = pgTable("disposals", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	status: text().notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	note: text(),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
	warehouseId: uuid("warehouse_id").notNull(),
	reasonId: uuid("reason_id").notNull(),
	disposedBy: uuid("disposed_by"),
	totalValue: numeric("total_value", { precision: 20, scale:  4 }).default('0').notNull(),
}, (table) => [
	index("disposals_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "disposals_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "disposals_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "disposals_created_by_fkey"
		}),
	foreignKey({
			columns: [table.disposedBy],
			foreignColumns: [users.id],
			name: "disposals_disposed_by_fkey"
		}),
	foreignKey({
			columns: [table.reasonId],
			foreignColumns: [disposalReasons.id],
			name: "disposals_reason_id_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "disposals_warehouse_id_fkey"
		}),
	unique("disposals_code_key").on(table.code),
	unique("disposals_client_uuid_key").on(table.clientUuid),
	check("disposals_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("disposals_status_check", sql`status = ANY (ARRAY['DRAFT'::text, 'COMPLETED'::text, 'CANCELLED'::text])`),
]);

export const internalIssueTypes = pgTable("internal_issue_types", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	name: text().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "internal_issue_types_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "internal_issue_types_updated_by_fkey"
		}),
	unique("internal_issue_types_name_key").on(table.name),
]);

export const internalIssues = pgTable("internal_issues", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	status: text().notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	note: text(),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
	warehouseId: uuid("warehouse_id").notNull(),
	issueTypeId: uuid("issue_type_id").notNull(),
	issuedBy: uuid("issued_by"),
	receiverUserId: uuid("receiver_user_id"),
	totalValue: numeric("total_value", { precision: 20, scale:  4 }).default('0').notNull(),
}, (table) => [
	index("internal_issues_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "internal_issues_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "internal_issues_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "internal_issues_created_by_fkey"
		}),
	foreignKey({
			columns: [table.issueTypeId],
			foreignColumns: [internalIssueTypes.id],
			name: "internal_issues_issue_type_id_fkey"
		}),
	foreignKey({
			columns: [table.issuedBy],
			foreignColumns: [users.id],
			name: "internal_issues_issued_by_fkey"
		}),
	foreignKey({
			columns: [table.receiverUserId],
			foreignColumns: [users.id],
			name: "internal_issues_receiver_user_id_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "internal_issues_warehouse_id_fkey"
		}),
	unique("internal_issues_code_key").on(table.code),
	unique("internal_issues_client_uuid_key").on(table.clientUuid),
	check("internal_issues_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("internal_issues_status_check", sql`status = ANY (ARRAY['DRAFT'::text, 'COMPLETED'::text, 'CANCELLED'::text])`),
]);

export const transfers = pgTable("transfers", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	status: text().notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	note: text(),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
	fromWarehouseId: uuid("from_warehouse_id").notNull(),
	toBranchId: uuid("to_branch_id").notNull(),
	toWarehouseId: uuid("to_warehouse_id").notNull(),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: 'string' }),
	receivedAt: timestamp("received_at", { withTimezone: true, mode: 'string' }),
	sentBy: uuid("sent_by"),
	receivedBy: uuid("received_by"),
	noteReceive: text("note_receive"),
	hasDiscrepancy: boolean("has_discrepancy").default(false).notNull(),
	priceLockedMismatch: boolean("price_locked_mismatch").default(false).notNull(),
	priceMismatchAmount: numeric("price_mismatch_amount", { precision: 20, scale:  4 }),
	totalQty: numeric("total_qty", { precision: 18, scale:  4 }).default('0').notNull(),
	totalValue: numeric("total_value", { precision: 20, scale:  4 }).default('0').notNull(),
}, (table) => [
	index("transfers_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("uuid_ops")),
	index("transfers_to_branch_idx").using("btree", table.toBranchId.asc().nullsLast().op("text_ops"), table.status.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "transfers_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "transfers_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "transfers_created_by_fkey"
		}),
	foreignKey({
			columns: [table.fromWarehouseId],
			foreignColumns: [warehouses.id],
			name: "transfers_from_warehouse_id_fkey"
		}),
	foreignKey({
			columns: [table.receivedBy],
			foreignColumns: [users.id],
			name: "transfers_received_by_fkey"
		}),
	foreignKey({
			columns: [table.sentBy],
			foreignColumns: [users.id],
			name: "transfers_sent_by_fkey"
		}),
	foreignKey({
			columns: [table.toBranchId],
			foreignColumns: [branches.id],
			name: "transfers_to_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.toWarehouseId],
			foreignColumns: [warehouses.id],
			name: "transfers_to_warehouse_id_fkey"
		}),
	unique("transfers_code_key").on(table.code),
	unique("transfers_client_uuid_key").on(table.clientUuid),
	check("transfers_check", sql`from_warehouse_id <> to_warehouse_id`),
	check("transfers_check1", sql`(received_at IS NULL) OR (received_at >= sent_at)`),
	check("transfers_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("transfers_status_check", sql`status = ANY (ARRAY['DRAFT'::text, 'IN_TRANSIT'::text, 'RECEIVED'::text, 'CANCELLED'::text])`),
]);

export const disposalLines = pgTable("disposal_lines", {
	id: uuid().primaryKey().notNull(),
	disposalId: uuid("disposal_id").notNull(),
	lineNo: integer("line_no").notNull(),
	productId: uuid("product_id").notNull(),
	baseProductId: uuid("base_product_id").notNull(),
	conversionValue: numeric("conversion_value", { precision: 18, scale:  4 }).notNull(),
	qty: numeric({ precision: 18, scale:  4 }).notNull(),
	baseQty: numeric("base_qty", { precision: 18, scale:  4 }).notNull(),
	note: text(),
	lotId: uuid("lot_id"),
	unitCost: numeric("unit_cost", { precision: 18, scale:  6 }).default('0').notNull(),
	value: numeric({ precision: 20, scale:  4 }).default('0').notNull(),
	serials: text().array(),
}, (table) => [
	foreignKey({
			columns: [table.baseProductId],
			foreignColumns: [products.id],
			name: "disposal_lines_base_product_id_fkey"
		}),
	foreignKey({
			columns: [table.disposalId],
			foreignColumns: [disposals.id],
			name: "disposal_lines_disposal_id_fkey"
		}),
	foreignKey({
			columns: [table.lotId],
			foreignColumns: [productLots.id],
			name: "disposal_lines_lot_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "disposal_lines_product_id_fkey"
		}),
	unique("disposal_lines_disposal_id_line_no_key").on(table.disposalId, table.lineNo),
	check("disposal_lines_conversion_value_check", sql`conversion_value > (0)::numeric`),
	check("disposal_lines_qty_check", sql`qty > (0)::numeric`),
]);

export const internalIssueLines = pgTable("internal_issue_lines", {
	id: uuid().primaryKey().notNull(),
	internalIssueId: uuid("internal_issue_id").notNull(),
	lineNo: integer("line_no").notNull(),
	productId: uuid("product_id").notNull(),
	baseProductId: uuid("base_product_id").notNull(),
	conversionValue: numeric("conversion_value", { precision: 18, scale:  4 }).notNull(),
	qty: numeric({ precision: 18, scale:  4 }).notNull(),
	baseQty: numeric("base_qty", { precision: 18, scale:  4 }).notNull(),
	note: text(),
	lotId: uuid("lot_id"),
	unitCost: numeric("unit_cost", { precision: 18, scale:  6 }).default('0').notNull(),
	value: numeric({ precision: 20, scale:  4 }).default('0').notNull(),
	serials: text().array(),
}, (table) => [
	foreignKey({
			columns: [table.baseProductId],
			foreignColumns: [products.id],
			name: "internal_issue_lines_base_product_id_fkey"
		}),
	foreignKey({
			columns: [table.internalIssueId],
			foreignColumns: [internalIssues.id],
			name: "internal_issue_lines_internal_issue_id_fkey"
		}),
	foreignKey({
			columns: [table.lotId],
			foreignColumns: [productLots.id],
			name: "internal_issue_lines_lot_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "internal_issue_lines_product_id_fkey"
		}),
	unique("internal_issue_lines_internal_issue_id_line_no_key").on(table.internalIssueId, table.lineNo),
	check("internal_issue_lines_conversion_value_check", sql`conversion_value > (0)::numeric`),
	check("internal_issue_lines_qty_check", sql`qty > (0)::numeric`),
]);

export const transferDiscrepancies = pgTable("transfer_discrepancies", {
	id: uuid().primaryKey().notNull(),
	transferId: uuid("transfer_id").notNull(),
	reportedBy: uuid("reported_by").notNull(),
	reportedAt: timestamp("reported_at", { withTimezone: true, mode: 'string' }).notNull(),
	note: text().notNull(),
	images: text().array(),
	status: text().default('OPEN').notNull(),
	resolvedBy: uuid("resolved_by"),
	resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: 'string' }),
	resolutionNote: text("resolution_note"),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
}, (table) => [
	uniqueIndex("transfer_discrepancies_open_uq").using("btree", table.transferId.asc().nullsLast().op("uuid_ops")).where(sql`(status = 'OPEN'::text)`),
	foreignKey({
			columns: [table.reportedBy],
			foreignColumns: [users.id],
			name: "transfer_discrepancies_reported_by_fkey"
		}),
	foreignKey({
			columns: [table.resolvedBy],
			foreignColumns: [users.id],
			name: "transfer_discrepancies_resolved_by_fkey"
		}),
	foreignKey({
			columns: [table.transferId],
			foreignColumns: [transfers.id],
			name: "transfer_discrepancies_transfer_id_fkey"
		}),
	check("transfer_discrepancies_note_check", sql`length(note) > 0`),
	check("transfer_discrepancies_status_check", sql`status = ANY (ARRAY['OPEN'::text, 'RESOLVED'::text])`),
]);

export const negativeStockAlerts = pgTable("negative_stock_alerts", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	invoiceId: uuid("invoice_id").notNull(),
	invoiceLineId: uuid("invoice_line_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	warehouseId: uuid("warehouse_id").notNull(),
	productId: uuid("product_id").notNull(),
	qtySold: numeric("qty_sold", { precision: 18, scale:  4 }).notNull(),
	onhandBefore: numeric("onhand_before", { precision: 18, scale:  4 }).notNull(),
	onhandAfter: numeric("onhand_after", { precision: 18, scale:  4 }).notNull(),
	soldAt: timestamp("sold_at", { withTimezone: true, mode: 'string' }).notNull(),
	syncedAt: timestamp("synced_at", { withTimezone: true, mode: 'string' }).notNull(),
	cashierId: uuid("cashier_id").notNull(),
	deviceId: uuid("device_id"),
	status: text().default('NEW').notNull(),
	resolvedBy: uuid("resolved_by"),
	resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: 'string' }),
	resolutionNote: text("resolution_note"),
	relatedDocType: text("related_doc_type"),
	relatedDocId: uuid("related_doc_id"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("negative_stock_alerts_branch_idx").using("btree", table.branchId.asc().nullsLast().op("text_ops"), table.status.asc().nullsLast().op("text_ops")),
	index("negative_stock_alerts_open_idx").using("btree", table.warehouseId.asc().nullsLast().op("uuid_ops"), table.productId.asc().nullsLast().op("uuid_ops")).where(sql`(status = 'NEW'::text)`),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "negative_stock_alerts_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cashierId],
			foreignColumns: [users.id],
			name: "negative_stock_alerts_cashier_id_fkey"
		}),
	foreignKey({
			columns: [table.deviceId],
			foreignColumns: [devices.id],
			name: "negative_stock_alerts_device_id_fkey"
		}),
	foreignKey({
			columns: [table.invoiceId],
			foreignColumns: [invoices.id],
			name: "negative_stock_alerts_invoice_id_fkey"
		}),
	foreignKey({
			columns: [table.invoiceLineId],
			foreignColumns: [invoiceLines.id],
			name: "negative_stock_alerts_invoice_line_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "negative_stock_alerts_product_id_fkey"
		}),
	foreignKey({
			columns: [table.resolvedBy],
			foreignColumns: [users.id],
			name: "negative_stock_alerts_resolved_by_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "negative_stock_alerts_warehouse_id_fkey"
		}),
	unique("negative_stock_alerts_code_key").on(table.code),
	unique("negative_stock_alerts_invoice_line_id_key").on(table.invoiceLineId),
	check("negative_stock_alerts_status_check", sql`status = ANY (ARRAY['NEW'::text, 'RECOVERED'::text, 'RESOLVED'::text])`),
]);

export const syncSessions = pgTable("sync_sessions", {
	id: uuid().primaryKey().notNull(),
	deviceId: uuid("device_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	lowerTxid: xid8("lower_txid").notNull(),
	upperTxid: xid8("upper_txid").notNull(),
	startedAt: timestamp("started_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	finishedAt: timestamp("finished_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "sync_sessions_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.deviceId],
			foreignColumns: [devices.id],
			name: "sync_sessions_device_id_fkey"
		}),
]);

export const offlineInvoiceIssues = pgTable("offline_invoice_issues", {
	id: uuid().primaryKey().notNull(),
	deviceId: uuid("device_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	invoiceId: uuid("invoice_id"),
	kind: text().notNull(),
	reasons: text().array().notNull(),
	payload: jsonb(),
	status: text().default('OPEN').notNull(),
	resolvedBy: uuid("resolved_by"),
	resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: 'string' }),
	note: text(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("offline_invoice_issues_idx").using("btree", table.branchId.asc().nullsLast().op("uuid_ops"), table.kind.asc().nullsLast().op("text_ops"), table.status.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "offline_invoice_issues_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.deviceId],
			foreignColumns: [devices.id],
			name: "offline_invoice_issues_device_id_fkey"
		}),
	foreignKey({
			columns: [table.invoiceId],
			foreignColumns: [invoices.id],
			name: "offline_invoice_issues_invoice_id_fkey"
		}),
	foreignKey({
			columns: [table.resolvedBy],
			foreignColumns: [users.id],
			name: "offline_invoice_issues_resolved_by_fkey"
		}),
	check("offline_invoice_issues_kind_check", sql`kind = ANY (ARRAY['ERROR'::text, 'REVIEW'::text, 'CLOCK_SUSPECT'::text, 'CUSTOMER_MERGED'::text])`),
	check("offline_invoice_issues_status_check", sql`status = ANY (ARRAY['OPEN'::text, 'RESOLVED'::text])`),
]);

export const transferLines = pgTable("transfer_lines", {
	id: uuid().primaryKey().notNull(),
	transferId: uuid("transfer_id").notNull(),
	lineNo: integer("line_no").notNull(),
	productId: uuid("product_id").notNull(),
	baseProductId: uuid("base_product_id").notNull(),
	conversionValue: numeric("conversion_value", { precision: 18, scale:  4 }).notNull(),
	qty: numeric({ precision: 18, scale:  4 }).notNull(),
	baseQty: numeric("base_qty", { precision: 18, scale:  4 }).notNull(),
	note: text(),
	lotId: uuid("lot_id"),
	transferPrice: numeric("transfer_price", { precision: 18, scale:  6 }).default('0').notNull(),
	value: numeric({ precision: 20, scale:  4 }).default('0').notNull(),
	serials: text().array(),
}, (table) => [
	foreignKey({
			columns: [table.baseProductId],
			foreignColumns: [products.id],
			name: "transfer_lines_base_product_id_fkey"
		}),
	foreignKey({
			columns: [table.lotId],
			foreignColumns: [productLots.id],
			name: "transfer_lines_lot_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "transfer_lines_product_id_fkey"
		}),
	foreignKey({
			columns: [table.transferId],
			foreignColumns: [transfers.id],
			name: "transfer_lines_transfer_id_fkey"
		}),
	unique("transfer_lines_transfer_id_line_no_key").on(table.transferId, table.lineNo),
	check("transfer_lines_conversion_value_check", sql`conversion_value > (0)::numeric`),
	check("transfer_lines_qty_check", sql`qty > (0)::numeric`),
]);

export const lotBalances = pgTable("lot_balances", {
	productId: uuid("product_id").notNull(),
	warehouseId: uuid("warehouse_id").notNull(),
	lotId: uuid("lot_id"),
	onHand: numeric("on_hand", { precision: 18, scale:  4 }).default('0').notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.lotId],
			foreignColumns: [productLots.id],
			name: "lot_balances_lot_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "lot_balances_product_id_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "lot_balances_warehouse_id_fkey"
		}),
	unique("lot_balances_product_id_warehouse_id_lot_id_key").on(table.productId, table.warehouseId, table.lotId),
]);

export const debtAllocations = pgTable("debt_allocations", {
	id: uuid().primaryKey().notNull(),
	partnerType: text("partner_type").notNull(),
	partnerId: uuid("partner_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	creditDocType: text("credit_doc_type").notNull(),
	creditDocId: uuid("credit_doc_id").notNull(),
	debitDocType: text("debit_doc_type").notNull(),
	debitDocId: uuid("debit_doc_id").notNull(),
	amount: numeric({ precision: 18, scale:  2 }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	reversedAt: timestamp("reversed_at", { withTimezone: true, mode: 'string' }),
	reversedByDocType: text("reversed_by_doc_type"),
	reversedByDocId: uuid("reversed_by_doc_id"),
}, (table) => [
	index("debt_allocations_credit_idx").using("btree", table.creditDocType.asc().nullsLast().op("text_ops"), table.creditDocId.asc().nullsLast().op("text_ops")).where(sql`(reversed_at IS NULL)`),
	index("debt_allocations_debit_idx").using("btree", table.debitDocType.asc().nullsLast().op("text_ops"), table.debitDocId.asc().nullsLast().op("uuid_ops")).where(sql`(reversed_at IS NULL)`),
	index("debt_allocations_partner_idx").using("btree", table.partnerType.asc().nullsLast().op("uuid_ops"), table.partnerId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "debt_allocations_branch_id_fkey"
		}),
	check("debt_allocations_amount_check", sql`amount > (0)::numeric`),
	check("debt_allocations_partner_type_check", sql`partner_type = ANY (ARRAY['CUSTOMER'::text, 'SUPPLIER'::text, 'DELIVERY'::text])`),
]);

export const stockMovements = pgTable("stock_movements", {
	id: uuid().primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	seq: bigint({ mode: "number" }).generatedAlwaysAsIdentity({ name: "stock_movements_seq_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	branchId: uuid("branch_id").notNull(),
	warehouseId: uuid("warehouse_id").notNull(),
	productId: uuid("product_id").notNull(),
	lotId: uuid("lot_id"),
	serialId: uuid("serial_id"),
	docType: text("doc_type").notNull(),
	docId: uuid("doc_id").notNull(),
	docLineId: uuid("doc_line_id"),
	docCode: text("doc_code").notNull(),
	docVersion: integer("doc_version").default(1).notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	stepKind: text("step_kind").notNull(),
	qtyChange: numeric("qty_change", { precision: 18, scale:  4 }).notNull(),
	stepValue: numeric("step_value", { precision: 20, scale:  4 }),
	unitCost: numeric("unit_cost", { precision: 18, scale:  6 }).notNull(),
	valueChange: numeric("value_change", { precision: 20, scale:  4 }).notNull(),
	costAdjustment: numeric("cost_adjustment", { precision: 20, scale:  4 }).default('0').notNull(),
	onhandAfter: numeric("onhand_after", { precision: 18, scale:  4 }).notNull(),
	branchQtyAfter: numeric("branch_qty_after", { precision: 18, scale:  4 }).notNull(),
	branchValueAfter: numeric("branch_value_after", { precision: 20, scale:  4 }).notNull(),
	costAfter: numeric("cost_after", { precision: 18, scale:  6 }).notNull(),
	reversesMovementId: uuid("reverses_movement_id"),
	sourceMovementId: uuid("source_movement_id"),
	partnerType: text("partner_type"),
	partnerId: uuid("partner_id"),
}, (table) => [
	index("stock_movements_branch_prod_idx").using("btree", table.productId.asc().nullsLast().op("uuid_ops"), table.branchId.asc().nullsLast().op("int8_ops"), table.txnTime.asc().nullsLast().op("int8_ops"), table.seq.asc().nullsLast().op("uuid_ops")),
	index("stock_movements_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.asc().nullsLast().op("uuid_ops")),
	index("stock_movements_card_idx").using("btree", table.productId.asc().nullsLast().op("timestamptz_ops"), table.warehouseId.asc().nullsLast().op("int8_ops"), table.txnTime.asc().nullsLast().op("uuid_ops"), table.seq.asc().nullsLast().op("int8_ops")),
	index("stock_movements_doc_idx").using("btree", table.docType.asc().nullsLast().op("text_ops"), table.docId.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("stock_movements_reverses_uq").using("btree", table.reversesMovementId.asc().nullsLast().op("uuid_ops")).where(sql`(reverses_movement_id IS NOT NULL)`),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "stock_movements_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.lotId],
			foreignColumns: [productLots.id],
			name: "stock_movements_lot_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "stock_movements_product_id_fkey"
		}),
	foreignKey({
			columns: [table.reversesMovementId],
			foreignColumns: [table.id],
			name: "stock_movements_reverses_movement_id_fkey"
		}),
	foreignKey({
			columns: [table.serialId],
			foreignColumns: [productSerials.id],
			name: "stock_movements_serial_id_fkey"
		}),
	foreignKey({
			columns: [table.sourceMovementId],
			foreignColumns: [table.id],
			name: "stock_movements_source_movement_id_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "stock_movements_warehouse_id_fkey"
		}),
	unique("stock_movements_seq_key").on(table.seq),
	check("stock_movements_qty_change_check", sql`qty_change <> (0)::numeric`),
	check("stock_movements_step_kind_check", sql`step_kind = ANY (ARRAY['OUT'::text, 'IN_PRICED'::text, 'IN_AT_CURRENT'::text, 'SUPPLIER_RETURN'::text, 'SAME_BRANCH_MOVE'::text])`),
]);

export const partnerLedger = pgTable("partner_ledger", {
	id: uuid().primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	seq: bigint({ mode: "number" }).generatedAlwaysAsIdentity({ name: "partner_ledger_seq_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	partnerType: text("partner_type").notNull(),
	partnerId: uuid("partner_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	docType: text("doc_type").notNull(),
	docId: uuid("doc_id").notNull(),
	docCode: text("doc_code").notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	amountChange: numeric("amount_change", { precision: 18, scale:  2 }).notNull(),
	balanceAfter: numeric("balance_after", { precision: 18, scale:  2 }).notNull(),
	reversesEntryId: uuid("reverses_entry_id"),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("partner_ledger_doc_idx").using("btree", table.docType.asc().nullsLast().op("text_ops"), table.docId.asc().nullsLast().op("text_ops")),
	index("partner_ledger_partner_idx").using("btree", table.partnerType.asc().nullsLast().op("timestamptz_ops"), table.partnerId.asc().nullsLast().op("text_ops"), table.txnTime.asc().nullsLast().op("text_ops"), table.seq.asc().nullsLast().op("timestamptz_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "partner_ledger_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.reversesEntryId],
			foreignColumns: [table.id],
			name: "partner_ledger_reverses_entry_id_fkey"
		}),
	unique("partner_ledger_seq_key").on(table.seq),
	unique("partner_ledger_reverses_entry_id_key").on(table.reversesEntryId),
	check("partner_ledger_amount_change_check", sql`amount_change <> (0)::numeric`),
	check("partner_ledger_partner_type_check", sql`partner_type = ANY (ARRAY['CUSTOMER'::text, 'SUPPLIER'::text, 'DELIVERY'::text])`),
]);

export const customerStats = pgTable("customer_stats", {
	customerId: uuid("customer_id").primaryKey().notNull(),
	branchId: uuid("branch_id").notNull(),
	debt: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	unallocatedCredit: numeric("unallocated_credit", { precision: 18, scale:  2 }).default('0').notNull(),
	totalInvoiced: numeric("total_invoiced", { precision: 18, scale:  2 }).default('0').notNull(),
	totalNet: numeric("total_net", { precision: 18, scale:  2 }).default('0').notNull(),
	invoiceCount: integer("invoice_count").default(0).notNull(),
	points: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	totalPoints: numeric("total_points", { precision: 18, scale:  2 }).default('0').notNull(),
	lastPurchaseAt: timestamp("last_purchase_at", { withTimezone: true, mode: 'string' }),
	oldestOpenDebtAt: timestamp("oldest_open_debt_at", { withTimezone: true, mode: 'string' }),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("customer_stats_sync_idx").using("btree", table.branchId.asc().nullsLast().op("xid8_ops"), table.txid.asc().nullsLast().op("xid8_ops")),
	index("customer_stats_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "customer_stats_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.customerId],
			foreignColumns: [customers.id],
			name: "customer_stats_customer_id_fkey"
		}),
]);

export const supplierStats = pgTable("supplier_stats", {
	supplierId: uuid("supplier_id").primaryKey().notNull(),
	branchId: uuid("branch_id").notNull(),
	debt: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	unallocatedCredit: numeric("unallocated_credit", { precision: 18, scale:  2 }).default('0').notNull(),
	totalPurchased: numeric("total_purchased", { precision: 18, scale:  2 }).default('0').notNull(),
	totalReturned: numeric("total_returned", { precision: 18, scale:  2 }).default('0').notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "supplier_stats_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.supplierId],
			foreignColumns: [suppliers.id],
			name: "supplier_stats_supplier_id_fkey"
		}),
]);

export const cashVouchers = pgTable("cash_vouchers", {
	id: uuid().primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	seq: bigint({ mode: "number" }).generatedAlwaysAsIdentity({ name: "cash_vouchers_seq_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	code: text().notNull(),
	direction: text().notNull(),
	fundId: uuid("fund_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	voucherTypeId: uuid("voucher_type_id").notNull(),
	method: text().notNull(),
	amount: numeric({ precision: 18, scale:  2 }).notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	businessDate: date("business_date").notNull(),
	partnerType: text("partner_type"),
	partnerId: uuid("partner_id"),
	payerPayeeName: text("payer_payee_name"),
	businessResult: boolean("business_result").default(false).notNull(),
	status: text().default('COMPLETED').notNull(),
	sourceDocType: text("source_doc_type").notNull(),
	sourceDocId: uuid("source_doc_id").notNull(),
	sourceDocCode: text("source_doc_code").notNull(),
	linkedVoucherId: uuid("linked_voucher_id"),
	reversesVoucherId: uuid("reverses_voucher_id"),
	shiftId: uuid("shift_id"),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	note: text(),
}, (table) => [
	index("cash_vouchers_fund_idx").using("btree", table.fundId.asc().nullsLast().op("uuid_ops"), table.branchId.asc().nullsLast().op("uuid_ops"), table.txnTime.asc().nullsLast().op("timestamptz_ops")),
	uniqueIndex("cash_vouchers_reverses_uq").using("btree", table.reversesVoucherId.asc().nullsLast().op("uuid_ops")).where(sql`(reverses_voucher_id IS NOT NULL)`),
	index("cash_vouchers_shift_idx").using("btree", table.shiftId.asc().nullsLast().op("uuid_ops")),
	index("cash_vouchers_source_idx").using("btree", table.sourceDocType.asc().nullsLast().op("text_ops"), table.sourceDocId.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "cash_vouchers_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "cash_vouchers_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "cash_vouchers_created_by_fkey"
		}),
	foreignKey({
			columns: [table.fundId],
			foreignColumns: [cashFunds.id],
			name: "cash_vouchers_fund_id_fkey"
		}),
	foreignKey({
			columns: [table.linkedVoucherId],
			foreignColumns: [table.id],
			name: "cash_vouchers_linked_voucher_id_fkey"
		}),
	foreignKey({
			columns: [table.reversesVoucherId],
			foreignColumns: [table.id],
			name: "cash_vouchers_reverses_voucher_id_fkey"
		}),
	foreignKey({
			columns: [table.shiftId],
			foreignColumns: [shifts.id],
			name: "cash_vouchers_shift_id_fkey"
		}),
	foreignKey({
			columns: [table.voucherTypeId],
			foreignColumns: [cashVoucherTypes.id],
			name: "cash_vouchers_voucher_type_id_fkey"
		}),
	unique("cash_vouchers_seq_key").on(table.seq),
	unique("cash_vouchers_code_key").on(table.code),
	check("cash_vouchers_amount_check", sql`amount > (0)::numeric`),
	check("cash_vouchers_direction_check", sql`direction = ANY (ARRAY['IN'::text, 'OUT'::text])`),
	check("cash_vouchers_status_check", sql`status = ANY (ARRAY['COMPLETED'::text, 'CANCELLED'::text])`),
]);

export const brands = pgTable("brands", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	name: text().notNull(),
	deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'string' }),
	txid: xid8("txid").notNull(),
}, (table) => [
	uniqueIndex("brands_name_uq").using("btree", sql`lower(name)`).where(sql`(deleted_at IS NULL)`),
	index("brands_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "brands_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "brands_updated_by_fkey"
		}),
]);

export const outboxEvents = pgTable("outbox_events", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "outbox_events_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	eventType: text("event_type").notNull(),
	payload: jsonb().notNull(),
	dedupeKey: text("dedupe_key"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	availableAt: timestamp("available_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	attempts: integer().default(0).notNull(),
	lastError: text("last_error"),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("outbox_events_pending_idx").using("btree", table.availableAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(sent_at IS NULL)`),
	unique("outbox_events_dedupe_key_key").on(table.dedupeKey),
]);

export const costRecalcQueue = pgTable("cost_recalc_queue", {
	id: uuid().primaryKey().notNull(),
	productId: uuid("product_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	fromTime: timestamp("from_time", { withTimezone: true, mode: 'string' }).notNull(),
	reason: text().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	claimedAt: timestamp("claimed_at", { withTimezone: true, mode: 'string' }),
	claimedBy: text("claimed_by"),
}, (table) => [
	uniqueIndex("cost_recalc_queue_pending_uq").using("btree", table.productId.asc().nullsLast().op("uuid_ops"), table.branchId.asc().nullsLast().op("uuid_ops")).where(sql`(claimed_at IS NULL)`),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "cost_recalc_queue_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "cost_recalc_queue_product_id_fkey"
		}),
]);

export const syncTombstones = pgTable("sync_tombstones", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "sync_tombstones_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	entity: text().notNull(),
	entityKey: jsonb("entity_key").notNull(),
	branchId: uuid("branch_id"),
	txid: xid8("txid").notNull(),
	deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("sync_tombstones_txid_idx").using("btree", table.txid.asc().nullsLast().op("int8_ops"), table.id.asc().nullsLast().op("int8_ops")),
]);

export const processedClientEvents = pgTable("processed_client_events", {
	clientUuid: uuid("client_uuid").primaryKey().notNull(),
	deviceId: uuid("device_id"),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	deviceSeq: bigint("device_seq", { mode: "number" }),
	actorId: uuid("actor_id").notNull(),
	command: text().notNull(),
	docType: text("doc_type").notNull(),
	docId: uuid("doc_id"),
	status: text().notNull(),
	response: jsonb(),
	requestHash: text("request_hash").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	processedAt: timestamp("processed_at", { withTimezone: true, mode: 'string' }),
	bodyHash: text("body_hash"),
}, (table) => [
	foreignKey({
			columns: [table.actorId],
			foreignColumns: [users.id],
			name: "processed_client_events_actor_id_fkey"
		}),
	foreignKey({
			columns: [table.deviceId],
			foreignColumns: [devices.id],
			name: "processed_client_events_device_id_fkey"
		}),
	check("processed_client_events_command_check", sql`command = ANY (ARRAY['POST'::text, 'CANCEL'::text, 'REPLACE'::text, 'TIME_CHANGE'::text])`),
	check("processed_client_events_status_check", sql`status = ANY (ARRAY['IN_PROGRESS'::text, 'DONE'::text, 'FAILED'::text])`),
]);

export const pointLedger = pgTable("point_ledger", {
	id: uuid().primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	seq: bigint({ mode: "number" }).generatedAlwaysAsIdentity({ name: "point_ledger_seq_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	customerId: uuid("customer_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	docType: text("doc_type").notNull(),
	docId: uuid("doc_id").notNull(),
	docLineId: uuid("doc_line_id"),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	pointsChange: numeric("points_change", { precision: 18, scale:  2 }).notNull(),
	balanceAfter: numeric("balance_after", { precision: 18, scale:  2 }).notNull(),
	reason: text().notNull(),
	reversesEntryId: uuid("reverses_entry_id"),
}, (table) => [
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "point_ledger_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.customerId],
			foreignColumns: [customers.id],
			name: "point_ledger_customer_id_fkey"
		}),
	foreignKey({
			columns: [table.reversesEntryId],
			foreignColumns: [table.id],
			name: "point_ledger_reverses_entry_id_fkey"
		}),
	unique("point_ledger_seq_key").on(table.seq),
	unique("point_ledger_reverses_entry_id_key").on(table.reversesEntryId),
]);

export const postedDocMetrics = pgTable("posted_doc_metrics", {
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity({ name: "posted_doc_metrics_id_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	docType: text("doc_type").notNull(),
	docId: uuid("doc_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	businessDate: date("business_date").notNull(),
	target: text().notNull(),
	metric: text().notNull(),
	method: text().default('').notNull(),
	productId: uuid("product_id"),
	amount: numeric({ precision: 20, scale:  4 }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	reversesId: bigint("reverses_id", { mode: "number" }),
}, (table) => [
	index("posted_doc_metrics_day_idx").using("btree", table.businessDate.asc().nullsLast().op("date_ops"), table.branchId.asc().nullsLast().op("date_ops")),
	index("posted_doc_metrics_doc_idx").using("btree", table.docType.asc().nullsLast().op("text_ops"), table.docId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "posted_doc_metrics_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "posted_doc_metrics_product_id_fkey"
		}),
	foreignKey({
			columns: [table.reversesId],
			foreignColumns: [table.id],
			name: "posted_doc_metrics_reverses_id_fkey"
		}),
	unique("posted_doc_metrics_reverses_id_key").on(table.reversesId),
	check("posted_doc_metrics_check", sql`(target = 'PRODUCT'::text) = (product_id IS NOT NULL)`),
	check("posted_doc_metrics_target_check", sql`target = ANY (ARRAY['BRANCH'::text, 'PRODUCT'::text])`),
]);

export const customerSaleEntries = pgTable("customer_sale_entries", {
	id: uuid().primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	seq: bigint({ mode: "number" }).generatedAlwaysAsIdentity({ name: "customer_sale_entries_seq_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	customerId: uuid("customer_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	docType: text("doc_type").notNull(),
	docId: uuid("doc_id").notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	invoiced: numeric({ precision: 18, scale:  2 }).notNull(),
	net: numeric({ precision: 18, scale:  2 }).notNull(),
	invoiceCount: integer("invoice_count").notNull(),
	reversesEntryId: uuid("reverses_entry_id"),
}, (table) => [
	index("customer_sale_entries_customer_idx").using("btree", table.customerId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.asc().nullsLast().op("uuid_ops")),
	index("customer_sale_entries_doc_idx").using("btree", table.docType.asc().nullsLast().op("uuid_ops"), table.docId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "customer_sale_entries_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.customerId],
			foreignColumns: [customers.id],
			name: "customer_sale_entries_customer_id_fkey"
		}),
	foreignKey({
			columns: [table.reversesEntryId],
			foreignColumns: [table.id],
			name: "customer_sale_entries_reverses_entry_id_fkey"
		}),
	unique("customer_sale_entries_seq_key").on(table.seq),
	unique("customer_sale_entries_reverses_entry_id_key").on(table.reversesEntryId),
]);

export const lineReturnEntries = pgTable("line_return_entries", {
	id: uuid().primaryKey().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	seq: bigint({ mode: "number" }).generatedAlwaysAsIdentity({ name: "line_return_entries_seq_seq", startWith: 1, increment: 1, minValue: 1, maxValue: 9223372036854775807, cache: 1 }),
	docType: text("doc_type").notNull(),
	docId: uuid("doc_id").notNull(),
	targetTable: text("target_table").notNull(),
	targetLineId: uuid("target_line_id").notNull(),
	qty: numeric({ precision: 18, scale:  4 }).notNull(),
	gross: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	preTax: numeric("pre_tax", { precision: 18, scale:  2 }).default('0').notNull(),
	vat: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	points: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	reversesEntryId: uuid("reverses_entry_id"),
}, (table) => [
	index("line_return_entries_doc_idx").using("btree", table.docType.asc().nullsLast().op("text_ops"), table.docId.asc().nullsLast().op("uuid_ops")),
	index("line_return_entries_target_idx").using("btree", table.targetTable.asc().nullsLast().op("uuid_ops"), table.targetLineId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.reversesEntryId],
			foreignColumns: [table.id],
			name: "line_return_entries_reverses_entry_id_fkey"
		}),
	unique("line_return_entries_seq_key").on(table.seq),
	unique("line_return_entries_reverses_entry_id_key").on(table.reversesEntryId),
	check("line_return_entries_target_table_check", sql`target_table = ANY (ARRAY['invoice_lines'::text, 'invoice_line_components'::text, 'purchase_receipt_lines'::text])`),
]);

export const invariantRuns = pgTable("invariant_runs", {
	id: uuid().primaryKey().notNull(),
	startedAt: timestamp("started_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	finishedAt: timestamp("finished_at", { withTimezone: true, mode: 'string' }),
	trigger: text().notNull(),
	replaySample: integer("replay_sample"),
	status: text().default('RUNNING').notNull(),
	problemCount: integer("problem_count").default(0).notNull(),
	problems: jsonb().default([]).notNull(),
	error: text(),
	startedBy: uuid("started_by"),
}, (table) => [
	index("invariant_runs_started_idx").using("btree", table.startedAt.desc().nullsFirst().op("timestamptz_ops")),
	foreignKey({
			columns: [table.startedBy],
			foreignColumns: [users.id],
			name: "invariant_runs_started_by_fkey"
		}),
	check("invariant_runs_status_check", sql`status = ANY (ARRAY['RUNNING'::text, 'OK'::text, 'PROBLEMS'::text, 'FAILED'::text])`),
	check("invariant_runs_trigger_check", sql`trigger = ANY (ARRAY['NIGHTLY'::text, 'MANUAL'::text])`),
]);

export const promotions = pgTable("promotions", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	code: text().notNull(),
	name: text().notNull(),
	kind: text().notNull(),
	status: text().default('ACTIVE').notNull(),
	startAt: timestamp("start_at", { withTimezone: true, mode: 'string' }),
	endAt: timestamp("end_at", { withTimezone: true, mode: 'string' }),
	branchIds: uuid("branch_ids").array(),
	customerGroupIds: uuid("customer_group_ids").array(),
	rules: jsonb().default({}).notNull(),
	note: text(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("promotions_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "promotions_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "promotions_updated_by_fkey"
		}),
	unique("promotions_code_key").on(table.code),
	check("promotions_check", sql`(start_at IS NULL) OR (end_at IS NULL) OR (start_at <= end_at)`),
	check("promotions_kind_check", sql`kind = ANY (ARRAY['INVOICE_DISCOUNT'::text, 'INVOICE_GIFT'::text, 'PRODUCT_DISCOUNT'::text, 'BUY_GET'::text])`),
	check("promotions_name_check", sql`length(name) > 0`),
	check("promotions_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const voucherCampaigns = pgTable("voucher_campaigns", {
	id: uuid().primaryKey().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedBy: uuid("updated_by"),
	code: text().notNull(),
	name: text().notNull(),
	value: numeric({ precision: 18, scale:  2 }).notNull(),
	minInvoiceTotal: numeric("min_invoice_total", { precision: 18, scale:  2 }).default('0').notNull(),
	startAt: timestamp("start_at", { withTimezone: true, mode: 'string' }),
	endAt: timestamp("end_at", { withTimezone: true, mode: 'string' }),
	branchIds: uuid("branch_ids").array(),
	status: text().default('ACTIVE').notNull(),
	note: text(),
}, (table) => [
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "voucher_campaigns_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "voucher_campaigns_updated_by_fkey"
		}),
	unique("voucher_campaigns_code_key").on(table.code),
	check("voucher_campaigns_min_invoice_total_check", sql`min_invoice_total >= (0)::numeric`),
	check("voucher_campaigns_name_check", sql`length(name) > 0`),
	check("voucher_campaigns_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
	check("voucher_campaigns_value_check", sql`value > (0)::numeric`),
]);

export const vouchers = pgTable("vouchers", {
	id: uuid().primaryKey().notNull(),
	campaignId: uuid("campaign_id").notNull(),
	code: text().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	status: text().default('ISSUED').notNull(),
	usedInvoiceId: uuid("used_invoice_id"),
	usedAt: timestamp("used_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("vouchers_campaign_idx").using("btree", table.campaignId.asc().nullsLast().op("text_ops"), table.status.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.campaignId],
			foreignColumns: [voucherCampaigns.id],
			name: "vouchers_campaign_id_fkey"
		}),
	foreignKey({
			columns: [table.usedInvoiceId],
			foreignColumns: [invoices.id],
			name: "vouchers_used_invoice_id_fkey"
		}),
	unique("vouchers_code_key").on(table.code),
	check("vouchers_check", sql`(status = 'USED'::text) = (used_invoice_id IS NOT NULL)`),
	check("vouchers_status_check", sql`status = ANY (ARRAY['ISSUED'::text, 'USED'::text, 'CANCELLED'::text])`),
]);

export const docLineSerials = pgTable("doc_line_serials", {
	id: uuid().primaryKey().notNull(),
	docType: text("doc_type").notNull(),
	docId: uuid("doc_id").notNull(),
	docVersion: integer("doc_version").default(1).notNull(),
	lineId: uuid("line_id"),
	productId: uuid("product_id").notNull(),
	serial: text().notNull(),
	fromStatus: text("from_status"),
	fromWarehouseId: uuid("from_warehouse_id"),
	toStatus: text("to_status").notNull(),
	toWarehouseId: uuid("to_warehouse_id"),
	reversedAt: timestamp("reversed_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("doc_line_serials_doc_idx").using("btree", table.docType.asc().nullsLast().op("text_ops"), table.docId.asc().nullsLast().op("uuid_ops")),
	index("doc_line_serials_serial_idx").using("btree", table.productId.asc().nullsLast().op("text_ops"), table.serial.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.fromWarehouseId],
			foreignColumns: [warehouses.id],
			name: "doc_line_serials_from_warehouse_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "doc_line_serials_product_id_fkey"
		}),
	foreignKey({
			columns: [table.toWarehouseId],
			foreignColumns: [warehouses.id],
			name: "doc_line_serials_to_warehouse_id_fkey"
		}),
]);

export const orders = pgTable("orders", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	warehouseId: uuid("warehouse_id").notNull(),
	status: text().default('OPEN').notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by").notNull(),
	updatedBy: uuid("updated_by"),
	soldBy: uuid("sold_by").notNull(),
	customerId: uuid("customer_id"),
	priceBookId: uuid("price_book_id"),
	saleChannelId: uuid("sale_channel_id"),
	expectedAt: timestamp("expected_at", { withTimezone: true, mode: 'string' }),
	receiverName: text("receiver_name"),
	receiverPhone: text("receiver_phone"),
	deliveryAddress: text("delivery_address"),
	note: text(),
	source: text().default('web').notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	version: integer().default(1).notNull(),
	totalGoods: numeric("total_goods", { precision: 18, scale:  2 }).default('0').notNull(),
	lineDiscountTotal: numeric("line_discount_total", { precision: 18, scale:  2 }).default('0').notNull(),
	discount: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	discountRatio: numeric("discount_ratio", { precision: 9, scale:  4 }),
	total: numeric({ precision: 18, scale:  2 }).notNull(),
	deposit: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	depositMethod: text("deposit_method"),
	depositFundId: uuid("deposit_fund_id"),
	depositUsed: numeric("deposit_used", { precision: 18, scale:  2 }).default('0').notNull(),
	completedAt: timestamp("completed_at", { withTimezone: true, mode: 'string' }),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
}, (table) => [
	index("orders_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.desc().nullsFirst().op("uuid_ops")),
	index("orders_customer_idx").using("btree", table.customerId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "orders_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "orders_created_by_fkey"
		}),
	foreignKey({
			columns: [table.customerId],
			foreignColumns: [customers.id],
			name: "orders_customer_id_fkey"
		}),
	foreignKey({
			columns: [table.depositFundId],
			foreignColumns: [cashFunds.id],
			name: "orders_deposit_fund_id_fkey"
		}),
	foreignKey({
			columns: [table.priceBookId],
			foreignColumns: [priceBooks.id],
			name: "orders_price_book_id_fkey"
		}),
	foreignKey({
			columns: [table.saleChannelId],
			foreignColumns: [saleChannels.id],
			name: "orders_sale_channel_id_fkey"
		}),
	foreignKey({
			columns: [table.soldBy],
			foreignColumns: [users.id],
			name: "orders_sold_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "orders_updated_by_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "orders_warehouse_id_fkey"
		}),
	unique("orders_code_key").on(table.code),
	unique("orders_client_uuid_key").on(table.clientUuid),
	check("orders_check", sql`(deposit_used >= (0)::numeric) AND (deposit_used <= deposit)`),
	check("orders_check1", sql`(status = 'CANCELLED'::text) = (cancelled_at IS NOT NULL)`),
	check("orders_check2", sql`(deposit = (0)::numeric) OR (customer_id IS NOT NULL)`),
	check("orders_deposit_check", sql`deposit >= (0)::numeric`),
	check("orders_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("orders_status_check", sql`status = ANY (ARRAY['OPEN'::text, 'COMPLETED'::text, 'CANCELLED'::text])`),
	check("orders_total_check", sql`total >= (0)::numeric`),
]);

export const orderLines = pgTable("order_lines", {
	id: uuid().primaryKey().notNull(),
	orderId: uuid("order_id").notNull(),
	lineNo: integer("line_no").notNull(),
	productId: uuid("product_id").notNull(),
	qty: numeric({ precision: 18, scale:  4 }).notNull(),
	unitPrice: numeric("unit_price", { precision: 18, scale:  4 }).notNull(),
	lineAmount: numeric("line_amount", { precision: 18, scale:  2 }).notNull(),
	lineDiscount: numeric("line_discount", { precision: 18, scale:  2 }).default('0').notNull(),
	lineDiscountRatio: numeric("line_discount_ratio", { precision: 9, scale:  4 }),
	promotionId: uuid("promotion_id"),
	deliveredQty: numeric("delivered_qty", { precision: 18, scale:  4 }).default('0').notNull(),
	note: text(),
}, (table) => [
	foreignKey({
			columns: [table.orderId],
			foreignColumns: [orders.id],
			name: "order_lines_order_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "order_lines_product_id_fkey"
		}),
	foreignKey({
			columns: [table.promotionId],
			foreignColumns: [promotions.id],
			name: "order_lines_promotion_id_fkey"
		}),
	unique("order_lines_order_id_line_no_key").on(table.orderId, table.lineNo),
	unique("order_lines_order_id_product_id_key").on(table.orderId, table.productId),
	check("order_lines_delivered_qty_check", sql`delivered_qty >= (0)::numeric`),
	check("order_lines_qty_check", sql`qty > (0)::numeric`),
	check("order_lines_unit_price_check", sql`unit_price >= (0)::numeric`),
]);

export const taxProfiles = pgTable("tax_profiles", {
	branchId: uuid("branch_id").primaryKey().notNull(),
	taxpayerType: text("taxpayer_type").default('HOUSEHOLD').notNull(),
	hkdMethod: text("hkd_method").default('RATE').notNull(),
	taxpayerName: text("taxpayer_name"),
	taxCode: text("tax_code"),
	address: text(),
	phone: text(),
	email: text(),
	bankAccount: text("bank_account"),
	taxOffice: text("tax_office"),
	defaultGroup: text("default_group").default('GOODS').notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedBy: uuid("updated_by"),
}, (table) => [
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "tax_profiles_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "tax_profiles_updated_by_fkey"
		}),
	check("tax_profiles_default_group_check", sql`default_group = ANY (ARRAY['GOODS'::text, 'SERVICE'::text, 'RENTAL'::text, 'PRODUCTION'::text, 'OTHER'::text])`),
	check("tax_profiles_hkd_method_check", sql`hkd_method = ANY (ARRAY['RATE'::text, 'PROFIT'::text])`),
	check("tax_profiles_taxpayer_type_check", sql`taxpayer_type = ANY (ARRAY['HOUSEHOLD'::text, 'ENTERPRISE'::text])`),
]);

export const taxCategoryGroups = pgTable("tax_category_groups", {
	categoryId: uuid("category_id").primaryKey().notNull(),
	groupCode: text("group_code").notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedBy: uuid("updated_by"),
}, (table) => [
	foreignKey({
			columns: [table.categoryId],
			foreignColumns: [categories.id],
			name: "tax_category_groups_category_id_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "tax_category_groups_updated_by_fkey"
		}),
	check("tax_category_groups_group_code_check", sql`group_code = ANY (ARRAY['GOODS'::text, 'SERVICE'::text, 'RENTAL'::text, 'PRODUCTION'::text, 'OTHER'::text])`),
]);

export const taxDeclarations = pgTable("tax_declarations", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	form: text().notNull(),
	periodYear: integer("period_year").notNull(),
	periodQuarter: integer("period_quarter"),
	revision: integer().default(0).notNull(),
	status: text().default('DRAFT').notNull(),
	revenue: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	vatAmount: numeric("vat_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	pitAmount: numeric("pit_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	data: jsonb().notNull(),
	note: text(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	submittedAt: timestamp("submitted_at", { withTimezone: true, mode: 'string' }),
	submittedBy: uuid("submitted_by"),
}, (table) => [
	uniqueIndex("tax_declarations_period_uq").using("btree", sql`branch_id`, sql`form`, sql`period_year`, sql`COALESCE(period_quarter, 0)`, sql`revision`),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "tax_declarations_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "tax_declarations_created_by_fkey"
		}),
	foreignKey({
			columns: [table.submittedBy],
			foreignColumns: [users.id],
			name: "tax_declarations_submitted_by_fkey"
		}),
	unique("tax_declarations_code_key").on(table.code),
	check("tax_declarations_check", sql`(form = 'HKD_QUARTER'::text) = (period_quarter IS NOT NULL)`),
	check("tax_declarations_check1", sql`(status = 'SUBMITTED'::text) = (submitted_at IS NOT NULL)`),
	check("tax_declarations_form_check", sql`form = ANY (ARRAY['HKD_QUARTER'::text, 'HKD_YEAR'::text])`),
	check("tax_declarations_period_quarter_check", sql`(period_quarter >= 1) AND (period_quarter <= 4)`),
	check("tax_declarations_period_year_check", sql`(period_year >= 2020) AND (period_year <= 2100)`),
	check("tax_declarations_revision_check", sql`revision >= 0`),
	check("tax_declarations_status_check", sql`status = ANY (ARRAY['DRAFT'::text, 'SUBMITTED'::text])`),
]);

export const einvoiceAccounts = pgTable("einvoice_accounts", {
	id: uuid().primaryKey().notNull(),
	name: text().notNull(),
	provider: text().notNull(),
	taxCode: text("tax_code").notNull(),
	templateCode: text("template_code"),
	series: text().notNull(),
	config: jsonb().default({}).notNull(),
	branchIds: uuid("branch_ids").array(),
	autoIssue: boolean("auto_issue").default(false).notNull(),
	status: text().default('ACTIVE').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdBy: uuid("created_by"),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedBy: uuid("updated_by"),
}, (table) => [
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "einvoice_accounts_created_by_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "einvoice_accounts_updated_by_fkey"
		}),
	check("einvoice_accounts_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const einvoiceDocuments = pgTable("einvoice_documents", {
	id: uuid().primaryKey().notNull(),
	invoiceId: uuid("invoice_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	accountId: uuid("account_id").notNull(),
	status: text().default('PENDING').notNull(),
	buyer: jsonb().default({}).notNull(),
	payload: jsonb().default({}).notNull(),
	total: numeric({ precision: 18, scale:  2 }).notNull(),
	vatTotal: numeric("vat_total", { precision: 18, scale:  2 }).default('0').notNull(),
	providerRef: text("provider_ref"),
	templateCode: text("template_code"),
	series: text(),
	invoiceNo: text("invoice_no"),
	lookupCode: text("lookup_code"),
	issuedAt: timestamp("issued_at", { withTimezone: true, mode: 'string' }),
	errorMessage: text("error_message"),
	attempts: integer().default(0).notNull(),
	nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	claimedUntil: timestamp("claimed_until", { withTimezone: true, mode: 'string' }),
	requestedBy: uuid("requested_by"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("einvoice_documents_branch_idx").using("btree", table.branchId.asc().nullsLast().op("uuid_ops"), table.status.asc().nullsLast().op("uuid_ops"), table.createdAt.desc().nullsFirst().op("uuid_ops")),
	index("einvoice_documents_pending_idx").using("btree", table.nextAttemptAt.asc().nullsLast().op("timestamptz_ops")).where(sql`(status = 'PENDING'::text)`),
	foreignKey({
			columns: [table.accountId],
			foreignColumns: [einvoiceAccounts.id],
			name: "einvoice_documents_account_id_fkey"
		}),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "einvoice_documents_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.invoiceId],
			foreignColumns: [invoices.id],
			name: "einvoice_documents_invoice_id_fkey"
		}),
	foreignKey({
			columns: [table.requestedBy],
			foreignColumns: [users.id],
			name: "einvoice_documents_requested_by_fkey"
		}),
	unique("einvoice_documents_invoice_id_key").on(table.invoiceId),
	check("einvoice_documents_check", sql`(status = 'ISSUED'::text) = (issued_at IS NOT NULL)`),
	check("einvoice_documents_status_check", sql`status = ANY (ARRAY['PENDING'::text, 'ISSUED'::text, 'ERROR'::text])`),
]);

export const commissionTables = pgTable("commission_tables", {
	id: uuid().primaryKey().notNull(),
	name: text().notNull(),
	status: text().default('ACTIVE').notNull(),
	branchIds: uuid("branch_ids").array(),
	note: text(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	check("commission_tables_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const commissionTableItems = pgTable("commission_table_items", {
	id: uuid().primaryKey().notNull(),
	tableId: uuid("table_id").notNull(),
	productId: uuid("product_id"),
	categoryId: uuid("category_id"),
	kind: text().notNull(),
	commissionRatio: numeric("commission_ratio", { precision: 9, scale:  4 }),
	amount: numeric({ precision: 18, scale:  2 }),
}, (table) => [
	uniqueIndex("commission_items_category_uq").using("btree", table.tableId.asc().nullsLast().op("uuid_ops"), table.categoryId.asc().nullsLast().op("uuid_ops")).where(sql`(category_id IS NOT NULL)`),
	uniqueIndex("commission_items_product_uq").using("btree", table.tableId.asc().nullsLast().op("uuid_ops"), table.productId.asc().nullsLast().op("uuid_ops")).where(sql`(product_id IS NOT NULL)`),
	foreignKey({
			columns: [table.categoryId],
			foreignColumns: [categories.id],
			name: "commission_table_items_category_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "commission_table_items_product_id_fkey"
		}),
	foreignKey({
			columns: [table.tableId],
			foreignColumns: [commissionTables.id],
			name: "commission_table_items_table_id_fkey"
		}).onDelete("cascade"),
	check("commission_table_items_amount_check", sql`(amount >= (0)::numeric) AND (amount = trunc(amount))`),
	check("commission_table_items_check", sql`(product_id IS NULL) <> (category_id IS NULL)`),
	check("commission_table_items_check1", sql`((kind = 'PERCENT'::text) = (commission_ratio IS NOT NULL)) AND ((kind = 'AMOUNT'::text) = (amount IS NOT NULL))`),
	check("commission_table_items_commission_ratio_check", sql`(commission_ratio >= (0)::numeric) AND (commission_ratio <= (100)::numeric)`),
	check("commission_table_items_kind_check", sql`kind = ANY (ARRAY['PERCENT'::text, 'AMOUNT'::text])`),
]);

export const employees = pgTable("employees", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	attendanceCode: text("attendance_code"),
	name: text().notNull(),
	phone: text(),
	idNumber: text("id_number"),
	birthDate: date("birth_date"),
	gender: text(),
	email: text(),
	address: text(),
	department: text(),
	jobTitle: text("job_title"),
	startDate: date("start_date"),
	userId: uuid("user_id"),
	payBranchId: uuid("pay_branch_id").notNull(),
	status: text().default('ACTIVE').notNull(),
	note: text(),
	salaryBasis: text("salary_basis"),
	baseRate: numeric("base_rate", { precision: 18, scale:  2 }).default('0').notNull(),
	standardDays: integer("standard_days").default(26).notNull(),
	overtimePerHour: numeric("overtime_per_hour", { precision: 18, scale:  2 }).default('0').notNull(),
	bonusTiers: jsonb("bonus_tiers").default([]).notNull(),
	allowances: jsonb().default([]).notNull(),
	deductions: jsonb().default([]).notNull(),
	commissionTableId: uuid("commission_table_id"),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	deletedAt: timestamp("deleted_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("employees_attendance_code_uq").using("btree", table.attendanceCode.asc().nullsLast().op("text_ops")).where(sql`((attendance_code IS NOT NULL) AND (deleted_at IS NULL))`),
	index("employees_pay_branch_idx").using("btree", table.payBranchId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.commissionTableId],
			foreignColumns: [commissionTables.id],
			name: "employees_commission_table_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "employees_created_by_fkey"
		}),
	foreignKey({
			columns: [table.payBranchId],
			foreignColumns: [branches.id],
			name: "employees_pay_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "employees_user_id_fkey"
		}),
	unique("employees_code_key").on(table.code),
	unique("employees_user_id_key").on(table.userId),
	check("employees_base_rate_check", sql`(base_rate >= (0)::numeric) AND (base_rate = trunc(base_rate))`),
	check("employees_gender_check", sql`gender = ANY (ARRAY['MALE'::text, 'FEMALE'::text])`),
	check("employees_overtime_per_hour_check", sql`overtime_per_hour >= (0)::numeric`),
	check("employees_salary_basis_check", sql`salary_basis = ANY (ARRAY['SHIFT'::text, 'HOUR'::text, 'STANDARD_DAY'::text, 'FIXED'::text])`),
	check("employees_standard_days_check", sql`(standard_days >= 1) AND (standard_days <= 31)`),
	check("employees_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const workShifts = pgTable("work_shifts", {
	id: uuid().primaryKey().notNull(),
	branchId: uuid("branch_id").notNull(),
	name: text().notNull(),
	startTime: text("start_time").notNull(),
	endTime: text("end_time").notNull(),
	status: text().default('ACTIVE').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("work_shifts_branch_idx").using("btree", table.branchId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "work_shifts_branch_id_fkey"
		}),
	check("work_shifts_end_time_check", sql`end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text`),
	check("work_shifts_start_time_check", sql`start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text`),
	check("work_shifts_status_check", sql`status = ANY (ARRAY['ACTIVE'::text, 'INACTIVE'::text])`),
]);

export const workSchedules = pgTable("work_schedules", {
	id: uuid().primaryKey().notNull(),
	employeeId: uuid("employee_id").notNull(),
	shiftId: uuid("shift_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	workDate: date("work_date").notNull(),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("work_schedules_branch_date_idx").using("btree", table.branchId.asc().nullsLast().op("date_ops"), table.workDate.asc().nullsLast().op("date_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "work_schedules_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "work_schedules_created_by_fkey"
		}),
	foreignKey({
			columns: [table.employeeId],
			foreignColumns: [employees.id],
			name: "work_schedules_employee_id_fkey"
		}),
	foreignKey({
			columns: [table.shiftId],
			foreignColumns: [workShifts.id],
			name: "work_schedules_shift_id_fkey"
		}),
	unique("work_schedules_employee_id_shift_id_work_date_key").on(table.employeeId, table.shiftId, table.workDate),
]);

export const attendances = pgTable("attendances", {
	id: uuid().primaryKey().notNull(),
	employeeId: uuid("employee_id").notNull(),
	shiftId: uuid("shift_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	workDate: date("work_date").notNull(),
	status: text().notNull(),
	checkIn: text("check_in"),
	checkOut: text("check_out"),
	workedMinutes: integer("worked_minutes").default(0).notNull(),
	lateMinutes: integer("late_minutes").default(0).notNull(),
	earlyMinutes: integer("early_minutes").default(0).notNull(),
	overtimeMinutes: integer("overtime_minutes").default(0).notNull(),
	note: text(),
	updatedBy: uuid("updated_by").notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("attendances_branch_date_idx").using("btree", table.branchId.asc().nullsLast().op("date_ops"), table.workDate.asc().nullsLast().op("uuid_ops")),
	index("attendances_employee_date_idx").using("btree", table.employeeId.asc().nullsLast().op("uuid_ops"), table.workDate.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "attendances_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.employeeId],
			foreignColumns: [employees.id],
			name: "attendances_employee_id_fkey"
		}),
	foreignKey({
			columns: [table.shiftId],
			foreignColumns: [workShifts.id],
			name: "attendances_shift_id_fkey"
		}),
	foreignKey({
			columns: [table.updatedBy],
			foreignColumns: [users.id],
			name: "attendances_updated_by_fkey"
		}),
	unique("attendances_employee_id_shift_id_work_date_key").on(table.employeeId, table.shiftId, table.workDate),
	check("attendances_check_in_check", sql`check_in ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text`),
	check("attendances_check_out_check", sql`check_out ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'::text`),
	check("attendances_early_minutes_check", sql`early_minutes >= 0`),
	check("attendances_late_minutes_check", sql`late_minutes >= 0`),
	check("attendances_overtime_minutes_check", sql`overtime_minutes >= 0`),
	check("attendances_status_check", sql`status = ANY (ARRAY['WORKED'::text, 'LEAVE_PAID'::text, 'LEAVE_UNPAID'::text])`),
	check("attendances_worked_minutes_check", sql`worked_minutes >= 0`),
]);

export const paysheets = pgTable("paysheets", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	name: text().notNull(),
	branchId: uuid("branch_id").notNull(),
	periodStart: date("period_start").notNull(),
	periodEnd: date("period_end").notNull(),
	status: text().default('DRAFT').notNull(),
	total: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	note: text(),
	createdBy: uuid("created_by").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	calculatedAt: timestamp("calculated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	lockedAt: timestamp("locked_at", { withTimezone: true, mode: 'string' }),
	lockedBy: uuid("locked_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelledBy: uuid("cancelled_by"),
}, (table) => [
	index("paysheets_branch_idx").using("btree", table.branchId.asc().nullsLast().op("date_ops"), table.periodStart.desc().nullsFirst().op("date_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "paysheets_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "paysheets_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "paysheets_created_by_fkey"
		}),
	foreignKey({
			columns: [table.lockedBy],
			foreignColumns: [users.id],
			name: "paysheets_locked_by_fkey"
		}),
	unique("paysheets_code_key").on(table.code),
	check("paysheets_check", sql`period_end >= period_start`),
	check("paysheets_check1", sql`(status = 'CANCELLED'::text) = (cancelled_at IS NOT NULL)`),
	check("paysheets_status_check", sql`status = ANY (ARRAY['DRAFT'::text, 'LOCKED'::text, 'CANCELLED'::text])`),
]);

export const payslips = pgTable("payslips", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	paysheetId: uuid("paysheet_id").notNull(),
	employeeId: uuid("employee_id").notNull(),
	workShifts: integer("work_shifts").default(0).notNull(),
	workDays: integer("work_days").default(0).notNull(),
	workMinutes: integer("work_minutes").default(0).notNull(),
	lateCount: integer("late_count").default(0).notNull(),
	earlyCount: integer("early_count").default(0).notNull(),
	overtimeMinutes: integer("overtime_minutes").default(0).notNull(),
	revenue: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	baseSalary: numeric("base_salary", { precision: 18, scale:  2 }).default('0').notNull(),
	overtimePay: numeric("overtime_pay", { precision: 18, scale:  2 }).default('0').notNull(),
	bonus: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	commission: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	allowance: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	deduction: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	extraBonus: numeric("extra_bonus", { precision: 18, scale:  2 }).default('0').notNull(),
	extraDeduction: numeric("extra_deduction", { precision: 18, scale:  2 }).default('0').notNull(),
	total: numeric({ precision: 18, scale:  2 }).default('0').notNull(),
	setup: jsonb().default({}).notNull(),
	note: text(),
}, (table) => [
	index("payslips_employee_idx").using("btree", table.employeeId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.employeeId],
			foreignColumns: [employees.id],
			name: "payslips_employee_id_fkey"
		}),
	foreignKey({
			columns: [table.paysheetId],
			foreignColumns: [paysheets.id],
			name: "payslips_paysheet_id_fkey"
		}),
	unique("payslips_code_key").on(table.code),
	unique("payslips_paysheet_id_employee_id_key").on(table.paysheetId, table.employeeId),
	check("payslips_check", sql`total = (((((((base_salary + overtime_pay) + bonus) + commission) + allowance) + extra_bonus) - deduction) - extra_deduction)`),
	check("payslips_extra_bonus_check", sql`extra_bonus >= (0)::numeric`),
	check("payslips_extra_deduction_check", sql`extra_deduction >= (0)::numeric`),
]);

export const fundBranchTransfers = pgTable("fund_branch_transfers", {
	id: uuid().primaryKey().notNull(),
	code: text().notNull(),
	fromBranchId: uuid("from_branch_id").notNull(),
	toBranchId: uuid("to_branch_id").notNull(),
	fromFundId: uuid("from_fund_id").notNull(),
	toFundId: uuid("to_fund_id"),
	amount: numeric({ precision: 18, scale:  2 }).notNull(),
	status: text().notNull(),
	note: text(),
	sendDocId: uuid("send_doc_id").notNull(),
	receiveDocId: uuid("receive_doc_id").notNull(),
	sentBy: uuid("sent_by").notNull(),
	sentAt: timestamp("sent_at", { withTimezone: true, mode: 'string' }).notNull(),
	receivedBy: uuid("received_by"),
	receivedAt: timestamp("received_at", { withTimezone: true, mode: 'string' }),
	cancelledBy: uuid("cancelled_by"),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelReason: text("cancel_reason"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("fund_branch_transfers_from_idx").using("btree", table.fromBranchId.asc().nullsLast().op("timestamptz_ops"), table.sentAt.desc().nullsFirst().op("timestamptz_ops")),
	index("fund_branch_transfers_to_idx").using("btree", table.toBranchId.asc().nullsLast().op("uuid_ops"), table.status.asc().nullsLast().op("text_ops"), table.sentAt.desc().nullsFirst().op("text_ops")),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "fund_branch_transfers_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.fromBranchId],
			foreignColumns: [branches.id],
			name: "fund_branch_transfers_from_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.fromFundId],
			foreignColumns: [cashFunds.id],
			name: "fund_branch_transfers_from_fund_id_fkey"
		}),
	foreignKey({
			columns: [table.receivedBy],
			foreignColumns: [users.id],
			name: "fund_branch_transfers_received_by_fkey"
		}),
	foreignKey({
			columns: [table.sendDocId],
			foreignColumns: [cashDocs.id],
			name: "fund_branch_transfers_send_doc_id_fkey"
		}),
	foreignKey({
			columns: [table.sentBy],
			foreignColumns: [users.id],
			name: "fund_branch_transfers_sent_by_fkey"
		}),
	foreignKey({
			columns: [table.toBranchId],
			foreignColumns: [branches.id],
			name: "fund_branch_transfers_to_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.toFundId],
			foreignColumns: [cashFunds.id],
			name: "fund_branch_transfers_to_fund_id_fkey"
		}),
	unique("fund_branch_transfers_code_key").on(table.code),
	check("fund_branch_transfers_amount_check", sql`(amount > (0)::numeric) AND (amount = trunc(amount))`),
	check("fund_branch_transfers_check", sql`from_branch_id <> to_branch_id`),
	check("fund_branch_transfers_status_check", sql`status = ANY (ARRAY['SENT'::text, 'RECEIVED'::text, 'CANCELLED'::text])`),
]);

export const usedHandoffTickets = pgTable("used_handoff_tickets", {
	jti: uuid().primaryKey().notNull(),
	usedAt: timestamp("used_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const userProductGroupScopes = pgTable("user_product_group_scopes", {
	userId: uuid("user_id").notNull(),
	categoryId: uuid("category_id").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.categoryId],
			foreignColumns: [categories.id],
			name: "user_product_group_scopes_category_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "user_product_group_scopes_user_id_fkey"
		}),
	primaryKey({ columns: [table.userId, table.categoryId], name: "user_product_group_scopes_pkey"}),
]);

export const purchaseCostTypeBranches = pgTable("purchase_cost_type_branches", {
	costTypeId: uuid("cost_type_id").notNull(),
	branchId: uuid("branch_id").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "purchase_cost_type_branches_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.costTypeId],
			foreignColumns: [purchaseCostTypes.id],
			name: "purchase_cost_type_branches_cost_type_id_fkey"
		}),
	primaryKey({ columns: [table.costTypeId, table.branchId], name: "purchase_cost_type_branches_pkey"}),
]);

export const employeeBranches = pgTable("employee_branches", {
	employeeId: uuid("employee_id").notNull(),
	branchId: uuid("branch_id").notNull(),
}, (table) => [
	index("employee_branches_branch_idx").using("btree", table.branchId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "employee_branches_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.employeeId],
			foreignColumns: [employees.id],
			name: "employee_branches_employee_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.employeeId, table.branchId], name: "employee_branches_pkey"}),
]);

export const userCustomerStaffScopes = pgTable("user_customer_staff_scopes", {
	userId: uuid("user_id").notNull(),
	targetUserId: uuid("target_user_id").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.targetUserId],
			foreignColumns: [users.id],
			name: "user_customer_staff_scopes_target_user_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "user_customer_staff_scopes_user_id_fkey"
		}),
	primaryKey({ columns: [table.userId, table.targetUserId], name: "user_customer_staff_scopes_pkey"}),
]);

export const rolePermissions = pgTable("role_permissions", {
	roleId: uuid("role_id").notNull(),
	permissionKey: text("permission_key").notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("role_permissions_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.roleId],
			foreignColumns: [roles.id],
			name: "role_permissions_role_id_fkey"
		}),
	primaryKey({ columns: [table.roleId, table.permissionKey], name: "role_permissions_pkey"}),
]);

export const productShelves = pgTable("product_shelves", {
	productId: uuid("product_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	shelfId: uuid("shelf_id").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "product_shelves_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "product_shelves_product_id_fkey"
		}),
	foreignKey({
			columns: [table.shelfId],
			foreignColumns: [shelves.id],
			name: "product_shelves_shelf_id_fkey"
		}),
	primaryKey({ columns: [table.productId, table.branchId, table.shelfId], name: "product_shelves_pkey"}),
]);

export const cashFundBranches = pgTable("cash_fund_branches", {
	fundId: uuid("fund_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("cash_fund_branches_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "cash_fund_branches_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.fundId],
			foreignColumns: [cashFunds.id],
			name: "cash_fund_branches_fund_id_fkey"
		}),
	primaryKey({ columns: [table.fundId, table.branchId], name: "cash_fund_branches_pkey"}),
]);

export const shiftCashCounts = pgTable("shift_cash_counts", {
	shiftId: uuid("shift_id").notNull(),
	denomination: integer().notNull(),
	count: integer().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.shiftId],
			foreignColumns: [shifts.id],
			name: "shift_cash_counts_shift_id_fkey"
		}),
	primaryKey({ columns: [table.shiftId, table.denomination], name: "shift_cash_counts_pkey"}),
	check("shift_cash_counts_count_check", sql`count >= 0`),
]);

export const cashFundUsers = pgTable("cash_fund_users", {
	fundId: uuid("fund_id").notNull(),
	userId: uuid("user_id").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("cash_fund_users_user_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.fundId],
			foreignColumns: [cashFunds.id],
			name: "cash_fund_users_fund_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "cash_fund_users_user_id_fkey"
		}),
	primaryKey({ columns: [table.fundId, table.userId], name: "cash_fund_users_pkey"}),
]);

export const userBranchRoles = pgTable("user_branch_roles", {
	userId: uuid("user_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	roleId: uuid("role_id").notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("user_branch_roles_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "user_branch_roles_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.roleId],
			foreignColumns: [roles.id],
			name: "user_branch_roles_role_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "user_branch_roles_user_id_fkey"
		}),
	primaryKey({ columns: [table.userId, table.branchId], name: "user_branch_roles_pkey"}),
]);

export const productBranchStatus = pgTable("product_branch_status", {
	productId: uuid("product_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	allowsSale: boolean("allows_sale").notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("product_branch_status_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "product_branch_status_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "product_branch_status_product_id_fkey"
		}),
	primaryKey({ columns: [table.productId, table.branchId], name: "product_branch_status_pkey"}),
]);

export const priceBookItems = pgTable("price_book_items", {
	priceBookId: uuid("price_book_id").notNull(),
	productId: uuid("product_id").notNull(),
	price: numeric({ precision: 18, scale:  4 }).notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("price_book_items_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.priceBookId],
			foreignColumns: [priceBooks.id],
			name: "price_book_items_price_book_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "price_book_items_product_id_fkey"
		}),
	primaryKey({ columns: [table.priceBookId, table.productId], name: "price_book_items_pkey"}),
	check("price_book_items_price_check", sql`price >= (0)::numeric`),
]);

export const userDevicePrefs = pgTable("user_device_prefs", {
	userId: uuid("user_id").notNull(),
	deviceId: uuid("device_id").notNull(),
	lastPriceBookId: uuid("last_price_book_id"),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.deviceId],
			foreignColumns: [devices.id],
			name: "user_device_prefs_device_id_fkey"
		}),
	foreignKey({
			columns: [table.lastPriceBookId],
			foreignColumns: [priceBooks.id],
			name: "user_device_prefs_last_price_book_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "user_device_prefs_user_id_fkey"
		}),
	primaryKey({ columns: [table.userId, table.deviceId], name: "user_device_prefs_pkey"}),
]);

export const shiftTotals = pgTable("shift_totals", {
	shiftId: uuid("shift_id").notNull(),
	kind: text().notNull(),
	method: text().notNull(),
	amount: numeric({ precision: 18, scale:  2 }).notNull(),
}, (table) => [
	foreignKey({
			columns: [table.shiftId],
			foreignColumns: [shifts.id],
			name: "shift_totals_shift_id_fkey"
		}),
	primaryKey({ columns: [table.shiftId, table.kind, table.method], name: "shift_totals_pkey"}),
	check("shift_totals_kind_check", sql`kind = ANY (ARRAY['SALE'::text, 'RECEIPT'::text, 'PAYMENT'::text, 'RETURN'::text])`),
]);

export const deviceSyncCursors = pgTable("device_sync_cursors", {
	deviceId: uuid("device_id").notNull(),
	entity: text().notNull(),
	lastTxid: xid8("last_txid").notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.deviceId],
			foreignColumns: [devices.id],
			name: "device_sync_cursors_device_id_fkey"
		}),
	primaryKey({ columns: [table.deviceId, table.entity], name: "device_sync_cursors_pkey"}),
]);

export const userPermissionOverrides = pgTable("user_permission_overrides", {
	userId: uuid("user_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	permissionKey: text("permission_key").notNull(),
	granted: boolean().notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("user_permission_overrides_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "user_permission_overrides_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "user_permission_overrides_user_id_fkey"
		}),
	primaryKey({ columns: [table.userId, table.branchId, table.permissionKey], name: "user_permission_overrides_pkey"}),
]);

export const fundDaily = pgTable("fund_daily", {
	fundId: uuid("fund_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	businessDate: date("business_date").notNull(),
	totalIn: numeric("total_in", { precision: 18, scale:  2 }).default('0').notNull(),
	totalOut: numeric("total_out", { precision: 18, scale:  2 }).default('0').notNull(),
}, (table) => [
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "fund_daily_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.fundId],
			foreignColumns: [cashFunds.id],
			name: "fund_daily_fund_id_fkey"
		}),
	primaryKey({ columns: [table.fundId, table.branchId, table.businessDate], name: "fund_daily_pkey"}),
]);

export const dailyBranchMetrics = pgTable("daily_branch_metrics", {
	businessDate: date("business_date").notNull(),
	branchId: uuid("branch_id").notNull(),
	metric: text().notNull(),
	method: text().default('').notNull(),
	amount: numeric({ precision: 20, scale:  4 }).default('0').notNull(),
}, (table) => [
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "daily_branch_metrics_branch_id_fkey"
		}),
	primaryKey({ columns: [table.businessDate, table.branchId, table.metric, table.method], name: "daily_branch_metrics_pkey"}),
]);

export const customerGroupMembers = pgTable("customer_group_members", {
	groupId: uuid("group_id").notNull(),
	customerId: uuid("customer_id").notNull(),
	source: text().notNull(),
	removed: boolean().default(false).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("customer_group_members_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.customerId],
			foreignColumns: [customers.id],
			name: "customer_group_members_customer_id_fkey"
		}),
	foreignKey({
			columns: [table.groupId],
			foreignColumns: [customerGroups.id],
			name: "customer_group_members_group_id_fkey"
		}),
	primaryKey({ columns: [table.groupId, table.customerId], name: "customer_group_members_pkey"}),
	check("customer_group_members_source_check", sql`source = ANY (ARRAY['AUTO'::text, 'MANUAL'::text])`),
]);

export const stockBalances = pgTable("stock_balances", {
	productId: uuid("product_id").notNull(),
	warehouseId: uuid("warehouse_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	onHand: numeric("on_hand", { precision: 18, scale:  4 }).default('0').notNull(),
	reserved: numeric({ precision: 18, scale:  4 }).default('0').notNull(),
	onOrder: numeric("on_order", { precision: 18, scale:  4 }).default('0').notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	txid: xid8("txid").notNull(),
}, (table) => [
	index("stock_balances_lock_idx").using("btree", table.branchId.asc().nullsLast().op("uuid_ops"), table.warehouseId.asc().nullsLast().op("uuid_ops"), table.productId.asc().nullsLast().op("uuid_ops")),
	index("stock_balances_sync_idx").using("btree", table.branchId.asc().nullsLast().op("xid8_ops"), table.txid.asc().nullsLast().op("uuid_ops")),
	index("stock_balances_txid_idx").using("btree", table.txid.asc().nullsLast().op("xid8_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "stock_balances_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "stock_balances_product_id_fkey"
		}),
	foreignKey({
			columns: [table.warehouseId],
			foreignColumns: [warehouses.id],
			name: "stock_balances_warehouse_id_fkey"
		}),
	primaryKey({ columns: [table.productId, table.warehouseId], name: "stock_balances_pkey"}),
]);

export const branchCosts = pgTable("branch_costs", {
	productId: uuid("product_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	onHandTotal: numeric("on_hand_total", { precision: 18, scale:  4 }).default('0').notNull(),
	stockValue: numeric("stock_value", { precision: 20, scale:  4 }).default('0').notNull(),
	avgCost: numeric("avg_cost", { precision: 18, scale:  6 }).default('0').notNull(),
	lastPurchasePrice: numeric("last_purchase_price", { precision: 18, scale:  4 }),
	isRecalculating: boolean("is_recalculating").default(false).notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "branch_costs_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "branch_costs_product_id_fkey"
		}),
	primaryKey({ columns: [table.productId, table.branchId], name: "branch_costs_pkey"}),
	check("branch_costs_check", sql`(on_hand_total <> (0)::numeric) OR (stock_value = (0)::numeric)`),
]);

export const openDebtItems = pgTable("open_debt_items", {
	partnerType: text("partner_type").notNull(),
	partnerId: uuid("partner_id").notNull(),
	branchId: uuid("branch_id").notNull(),
	docType: text("doc_type").notNull(),
	docId: uuid("doc_id").notNull(),
	docCode: text("doc_code").notNull(),
	docTime: timestamp("doc_time", { withTimezone: true, mode: 'string' }).notNull(),
	side: text().notNull(),
	originalAmount: numeric("original_amount", { precision: 18, scale:  2 }).notNull(),
	remaining: numeric({ precision: 18, scale:  2 }).notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("open_debt_items_open_idx").using("btree", table.partnerType.asc().nullsLast().op("text_ops"), table.partnerId.asc().nullsLast().op("text_ops"), table.side.asc().nullsLast().op("text_ops"), table.docTime.asc().nullsLast().op("uuid_ops")).where(sql`(remaining > (0)::numeric)`),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "open_debt_items_branch_id_fkey"
		}),
	primaryKey({ columns: [table.docType, table.docId, table.side], name: "open_debt_items_pkey"}),
	check("open_debt_items_original_amount_check", sql`original_amount > (0)::numeric`),
	check("open_debt_items_partner_type_check", sql`partner_type = ANY (ARRAY['CUSTOMER'::text, 'SUPPLIER'::text, 'DELIVERY'::text])`),
	check("open_debt_items_remaining_check", sql`remaining >= (0)::numeric`),
	check("open_debt_items_side_check", sql`side = ANY (ARRAY['DEBIT'::text, 'CREDIT'::text])`),
]);


export const postedDocuments = pgTable("posted_documents", {
	docType: text("doc_type").notNull(),
	docId: uuid("doc_id").notNull(),
	code: text().notNull(),
	version: integer().default(1).notNull(),
	branchId: uuid("branch_id").notNull(),
	txnTime: timestamp("txn_time", { withTimezone: true, mode: 'string' }).notNull(),
	status: text().notNull(),
	source: text().notNull(),
	clientUuid: uuid("client_uuid").notNull(),
	createdBy: uuid("created_by").notNull(),
	postedAt: timestamp("posted_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	cancelledBy: uuid("cancelled_by"),
	cancelReason: text("cancel_reason"),
	replacesDocId: uuid("replaces_doc_id"),
	replacedByDocId: uuid("replaced_by_doc_id"),
}, (table) => [
	index("posted_documents_branch_time_idx").using("btree", table.branchId.asc().nullsLast().op("timestamptz_ops"), table.txnTime.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("posted_documents_code_uq").using("btree", table.docType.asc().nullsLast().op("text_ops"), table.code.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "posted_documents_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.cancelledBy],
			foreignColumns: [users.id],
			name: "posted_documents_cancelled_by_fkey"
		}),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [users.id],
			name: "posted_documents_created_by_fkey"
		}),
	primaryKey({ columns: [table.docType, table.docId], name: "posted_documents_pkey"}),
	check("posted_documents_check", sql`(status = 'CANCELLED'::text) = (cancelled_at IS NOT NULL)`),
	check("posted_documents_source_check", sql`source = ANY (ARRAY['web'::text, 'pos'::text, 'offline'::text, 'api'::text, 'import'::text])`),
	check("posted_documents_status_check", sql`status = ANY (ARRAY['POSTED'::text, 'CANCELLED'::text])`),
	check("posted_documents_version_check", sql`version >= 1`),
]);

export const dailyProductStats = pgTable("daily_product_stats", {
	businessDate: date("business_date").notNull(),
	branchId: uuid("branch_id").notNull(),
	productId: uuid("product_id").notNull(),
	qtySold: numeric("qty_sold", { precision: 18, scale:  4 }).default('0').notNull(),
	goodsAmount: numeric("goods_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	discountAmount: numeric("discount_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	revenuePreTax: numeric("revenue_pre_tax", { precision: 18, scale:  2 }).default('0').notNull(),
	vatAmount: numeric("vat_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	grossAmount: numeric("gross_amount", { precision: 18, scale:  2 }).default('0').notNull(),
	cogs: numeric({ precision: 20, scale:  4 }).default('0').notNull(),
	qtyReturned: numeric("qty_returned", { precision: 18, scale:  4 }).default('0').notNull(),
	returnPreTax: numeric("return_pre_tax", { precision: 18, scale:  2 }).default('0').notNull(),
	returnVat: numeric("return_vat", { precision: 18, scale:  2 }).default('0').notNull(),
	returnCogs: numeric("return_cogs", { precision: 20, scale:  4 }).default('0').notNull(),
	costAdjustment: numeric("cost_adjustment", { precision: 20, scale:  4 }).default('0').notNull(),
	qtyIn: numeric("qty_in", { precision: 18, scale:  4 }).default('0').notNull(),
	valueIn: numeric("value_in", { precision: 20, scale:  4 }).default('0').notNull(),
	qtyOut: numeric("qty_out", { precision: 18, scale:  4 }).default('0').notNull(),
	valueOut: numeric("value_out", { precision: 20, scale:  4 }).default('0').notNull(),
	disposalValue: numeric("disposal_value", { precision: 20, scale:  4 }).default('0').notNull(),
	internalIssueValue: numeric("internal_issue_value", { precision: 20, scale:  4 }).default('0').notNull(),
	stocktakeGainValue: numeric("stocktake_gain_value", { precision: 20, scale:  4 }).default('0').notNull(),
	stocktakeLossValue: numeric("stocktake_loss_value", { precision: 20, scale:  4 }).default('0').notNull(),
}, (table) => [
	foreignKey({
			columns: [table.branchId],
			foreignColumns: [branches.id],
			name: "daily_product_stats_branch_id_fkey"
		}),
	foreignKey({
			columns: [table.productId],
			foreignColumns: [products.id],
			name: "daily_product_stats_product_id_fkey"
		}),
	primaryKey({ columns: [table.businessDate, table.branchId, table.productId], name: "daily_product_stats_pkey"}),
]);
