// TỰ SINH — KHÔNG SỬA TAY.
import { relations } from "drizzle-orm/relations";
import { users, branches, warehouses, roles, userAccessWindows, devices, sessions, settings, purchaseOrders, suppliers, purchaseOrderLines, products, notifications, printTemplates, categories, shelves, brands, productBarcodes, productAttributes, productImages, productFormulas, priceBooks, customers, priceBookScopes, priceHistory, productLots, productSerials, customerGroups, supplierGroups, cashFunds, cashVoucherTypes, saleChannels, shifts, cashDocs, cashDocAllocations, paymentDiscounts, purchaseCostTypes, purchaseReceiptCosts, purchaseReceipts, debtAdjustments, purchaseReceiptLines, purchaseReceiptVersions, purchaseReturns, purchaseReturnLines, surchargeTypes, invoices, orders, promotions, invoiceLines, invoicePayments, vouchers, invoiceLineComponents, invoiceSurcharges, salesReturns, salesReturnLines, salesReturnLineComponents, stocktakeLines, stocktakes, salesReturnSurcharges, disposalReasons, disposals, internalIssueTypes, internalIssues, transfers, disposalLines, internalIssueLines, transferDiscrepancies, negativeStockAlerts, syncSessions, offlineInvoiceIssues, transferLines, lotBalances, debtAllocations, stockMovements, partnerLedger, customerStats, supplierStats, cashVouchers, costRecalcQueue, processedClientEvents, pointLedger, postedDocMetrics, customerSaleEntries, lineReturnEntries, invariantRuns, voucherCampaigns, docLineSerials, orderLines, taxProfiles, taxCategoryGroups, taxDeclarations, einvoiceAccounts, einvoiceDocuments, commissionTableItems, commissionTables, employees, workShifts, workSchedules, attendances, paysheets, payslips, fundBranchTransfers, userProductGroupScopes, purchaseCostTypeBranches, employeeBranches, userCustomerStaffScopes, rolePermissions, productShelves, cashFundBranches, shiftCashCounts, cashFundUsers, userBranchRoles, productBranchStatus, priceBookItems, userDevicePrefs, shiftTotals, deviceSyncCursors, userPermissionOverrides, fundDaily, dailyBranchMetrics, customerGroupMembers, stockBalances, branchCosts, openDebtItems, postedDocuments, dailyProductStats } from "./schema";

export const usersRelations = relations(users, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [users.createdBy],
		references: [users.id],
		relationName: "users_createdBy_users_id"
	}),
	users_createdBy: many(users, {
		relationName: "users_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [users.updatedBy],
		references: [users.id],
		relationName: "users_updatedBy_users_id"
	}),
	users_updatedBy: many(users, {
		relationName: "users_updatedBy_users_id"
	}),
	branches_createdBy: many(branches, {
		relationName: "branches_createdBy_users_id"
	}),
	branches_updatedBy: many(branches, {
		relationName: "branches_updatedBy_users_id"
	}),
	warehouses_createdBy: many(warehouses, {
		relationName: "warehouses_createdBy_users_id"
	}),
	warehouses_updatedBy: many(warehouses, {
		relationName: "warehouses_updatedBy_users_id"
	}),
	roles_createdBy: many(roles, {
		relationName: "roles_createdBy_users_id"
	}),
	roles_updatedBy: many(roles, {
		relationName: "roles_updatedBy_users_id"
	}),
	userAccessWindows: many(userAccessWindows),
	devices_createdBy: many(devices, {
		relationName: "devices_createdBy_users_id"
	}),
	devices_updatedBy: many(devices, {
		relationName: "devices_updatedBy_users_id"
	}),
	sessions: many(sessions),
	settings_createdBy: many(settings, {
		relationName: "settings_createdBy_users_id"
	}),
	settings_updatedBy: many(settings, {
		relationName: "settings_updatedBy_users_id"
	}),
	purchaseOrders_cancelledBy: many(purchaseOrders, {
		relationName: "purchaseOrders_cancelledBy_users_id"
	}),
	purchaseOrders_createdBy: many(purchaseOrders, {
		relationName: "purchaseOrders_createdBy_users_id"
	}),
	purchaseOrders_updatedBy: many(purchaseOrders, {
		relationName: "purchaseOrders_updatedBy_users_id"
	}),
	notifications: many(notifications),
	printTemplates_createdBy: many(printTemplates, {
		relationName: "printTemplates_createdBy_users_id"
	}),
	printTemplates_updatedBy: many(printTemplates, {
		relationName: "printTemplates_updatedBy_users_id"
	}),
	categories_createdBy: many(categories, {
		relationName: "categories_createdBy_users_id"
	}),
	categories_updatedBy: many(categories, {
		relationName: "categories_updatedBy_users_id"
	}),
	shelves_createdBy: many(shelves, {
		relationName: "shelves_createdBy_users_id"
	}),
	shelves_updatedBy: many(shelves, {
		relationName: "shelves_updatedBy_users_id"
	}),
	products_createdBy: many(products, {
		relationName: "products_createdBy_users_id"
	}),
	products_updatedBy: many(products, {
		relationName: "products_updatedBy_users_id"
	}),
	priceBooks_createdBy: many(priceBooks, {
		relationName: "priceBooks_createdBy_users_id"
	}),
	priceBooks_updatedBy: many(priceBooks, {
		relationName: "priceBooks_updatedBy_users_id"
	}),
	customers_createdBy: many(customers, {
		relationName: "customers_createdBy_users_id"
	}),
	customers_ownerUserId: many(customers, {
		relationName: "customers_ownerUserId_users_id"
	}),
	customers_updatedBy: many(customers, {
		relationName: "customers_updatedBy_users_id"
	}),
	priceHistories: many(priceHistory),
	productLots_createdBy: many(productLots, {
		relationName: "productLots_createdBy_users_id"
	}),
	productLots_updatedBy: many(productLots, {
		relationName: "productLots_updatedBy_users_id"
	}),
	productSerials_createdBy: many(productSerials, {
		relationName: "productSerials_createdBy_users_id"
	}),
	productSerials_updatedBy: many(productSerials, {
		relationName: "productSerials_updatedBy_users_id"
	}),
	customerGroups_createdBy: many(customerGroups, {
		relationName: "customerGroups_createdBy_users_id"
	}),
	customerGroups_ownerUserId: many(customerGroups, {
		relationName: "customerGroups_ownerUserId_users_id"
	}),
	customerGroups_updatedBy: many(customerGroups, {
		relationName: "customerGroups_updatedBy_users_id"
	}),
	supplierGroups_createdBy: many(supplierGroups, {
		relationName: "supplierGroups_createdBy_users_id"
	}),
	supplierGroups_updatedBy: many(supplierGroups, {
		relationName: "supplierGroups_updatedBy_users_id"
	}),
	suppliers_createdBy: many(suppliers, {
		relationName: "suppliers_createdBy_users_id"
	}),
	suppliers_updatedBy: many(suppliers, {
		relationName: "suppliers_updatedBy_users_id"
	}),
	cashFunds_createdBy: many(cashFunds, {
		relationName: "cashFunds_createdBy_users_id"
	}),
	cashFunds_updatedBy: many(cashFunds, {
		relationName: "cashFunds_updatedBy_users_id"
	}),
	cashVoucherTypes_createdBy: many(cashVoucherTypes, {
		relationName: "cashVoucherTypes_createdBy_users_id"
	}),
	cashVoucherTypes_updatedBy: many(cashVoucherTypes, {
		relationName: "cashVoucherTypes_updatedBy_users_id"
	}),
	saleChannels_createdBy: many(saleChannels, {
		relationName: "saleChannels_createdBy_users_id"
	}),
	saleChannels_updatedBy: many(saleChannels, {
		relationName: "saleChannels_updatedBy_users_id"
	}),
	shifts_confirmedBy: many(shifts, {
		relationName: "shifts_confirmedBy_users_id"
	}),
	shifts_userId: many(shifts, {
		relationName: "shifts_userId_users_id"
	}),
	cashDocs_cancelledBy: many(cashDocs, {
		relationName: "cashDocs_cancelledBy_users_id"
	}),
	cashDocs_createdBy: many(cashDocs, {
		relationName: "cashDocs_createdBy_users_id"
	}),
	paymentDiscounts_cancelledBy: many(paymentDiscounts, {
		relationName: "paymentDiscounts_cancelledBy_users_id"
	}),
	paymentDiscounts_createdBy: many(paymentDiscounts, {
		relationName: "paymentDiscounts_createdBy_users_id"
	}),
	purchaseCostTypes_createdBy: many(purchaseCostTypes, {
		relationName: "purchaseCostTypes_createdBy_users_id"
	}),
	purchaseCostTypes_updatedBy: many(purchaseCostTypes, {
		relationName: "purchaseCostTypes_updatedBy_users_id"
	}),
	purchaseReceipts_cancelledBy: many(purchaseReceipts, {
		relationName: "purchaseReceipts_cancelledBy_users_id"
	}),
	purchaseReceipts_createdBy: many(purchaseReceipts, {
		relationName: "purchaseReceipts_createdBy_users_id"
	}),
	purchaseReceipts_receivedBy: many(purchaseReceipts, {
		relationName: "purchaseReceipts_receivedBy_users_id"
	}),
	debtAdjustments_cancelledBy: many(debtAdjustments, {
		relationName: "debtAdjustments_cancelledBy_users_id"
	}),
	debtAdjustments_createdBy: many(debtAdjustments, {
		relationName: "debtAdjustments_createdBy_users_id"
	}),
	purchaseReceiptVersions: many(purchaseReceiptVersions),
	purchaseReturns_cancelledBy: many(purchaseReturns, {
		relationName: "purchaseReturns_cancelledBy_users_id"
	}),
	purchaseReturns_createdBy: many(purchaseReturns, {
		relationName: "purchaseReturns_createdBy_users_id"
	}),
	purchaseReturns_returnedBy: many(purchaseReturns, {
		relationName: "purchaseReturns_returnedBy_users_id"
	}),
	surchargeTypes_createdBy: many(surchargeTypes, {
		relationName: "surchargeTypes_createdBy_users_id"
	}),
	surchargeTypes_updatedBy: many(surchargeTypes, {
		relationName: "surchargeTypes_updatedBy_users_id"
	}),
	invoices_cancelledBy: many(invoices, {
		relationName: "invoices_cancelledBy_users_id"
	}),
	invoices_cashierId: many(invoices, {
		relationName: "invoices_cashierId_users_id"
	}),
	invoices_createdBy: many(invoices, {
		relationName: "invoices_createdBy_users_id"
	}),
	invoices_soldBy: many(invoices, {
		relationName: "invoices_soldBy_users_id"
	}),
	salesReturns_cancelledBy: many(salesReturns, {
		relationName: "salesReturns_cancelledBy_users_id"
	}),
	salesReturns_createdBy: many(salesReturns, {
		relationName: "salesReturns_createdBy_users_id"
	}),
	salesReturns_receivedBy: many(salesReturns, {
		relationName: "salesReturns_receivedBy_users_id"
	}),
	stocktakeLines: many(stocktakeLines),
	stocktakes_cancelledBy: many(stocktakes, {
		relationName: "stocktakes_cancelledBy_users_id"
	}),
	stocktakes_countedBy: many(stocktakes, {
		relationName: "stocktakes_countedBy_users_id"
	}),
	stocktakes_createdBy: many(stocktakes, {
		relationName: "stocktakes_createdBy_users_id"
	}),
	disposalReasons_createdBy: many(disposalReasons, {
		relationName: "disposalReasons_createdBy_users_id"
	}),
	disposalReasons_updatedBy: many(disposalReasons, {
		relationName: "disposalReasons_updatedBy_users_id"
	}),
	disposals_cancelledBy: many(disposals, {
		relationName: "disposals_cancelledBy_users_id"
	}),
	disposals_createdBy: many(disposals, {
		relationName: "disposals_createdBy_users_id"
	}),
	disposals_disposedBy: many(disposals, {
		relationName: "disposals_disposedBy_users_id"
	}),
	internalIssueTypes_createdBy: many(internalIssueTypes, {
		relationName: "internalIssueTypes_createdBy_users_id"
	}),
	internalIssueTypes_updatedBy: many(internalIssueTypes, {
		relationName: "internalIssueTypes_updatedBy_users_id"
	}),
	internalIssues_cancelledBy: many(internalIssues, {
		relationName: "internalIssues_cancelledBy_users_id"
	}),
	internalIssues_createdBy: many(internalIssues, {
		relationName: "internalIssues_createdBy_users_id"
	}),
	internalIssues_issuedBy: many(internalIssues, {
		relationName: "internalIssues_issuedBy_users_id"
	}),
	internalIssues_receiverUserId: many(internalIssues, {
		relationName: "internalIssues_receiverUserId_users_id"
	}),
	transfers_cancelledBy: many(transfers, {
		relationName: "transfers_cancelledBy_users_id"
	}),
	transfers_createdBy: many(transfers, {
		relationName: "transfers_createdBy_users_id"
	}),
	transfers_receivedBy: many(transfers, {
		relationName: "transfers_receivedBy_users_id"
	}),
	transfers_sentBy: many(transfers, {
		relationName: "transfers_sentBy_users_id"
	}),
	transferDiscrepancies_reportedBy: many(transferDiscrepancies, {
		relationName: "transferDiscrepancies_reportedBy_users_id"
	}),
	transferDiscrepancies_resolvedBy: many(transferDiscrepancies, {
		relationName: "transferDiscrepancies_resolvedBy_users_id"
	}),
	negativeStockAlerts_cashierId: many(negativeStockAlerts, {
		relationName: "negativeStockAlerts_cashierId_users_id"
	}),
	negativeStockAlerts_resolvedBy: many(negativeStockAlerts, {
		relationName: "negativeStockAlerts_resolvedBy_users_id"
	}),
	offlineInvoiceIssues: many(offlineInvoiceIssues),
	cashVouchers_cancelledBy: many(cashVouchers, {
		relationName: "cashVouchers_cancelledBy_users_id"
	}),
	cashVouchers_createdBy: many(cashVouchers, {
		relationName: "cashVouchers_createdBy_users_id"
	}),
	brands_createdBy: many(brands, {
		relationName: "brands_createdBy_users_id"
	}),
	brands_updatedBy: many(brands, {
		relationName: "brands_updatedBy_users_id"
	}),
	processedClientEvents: many(processedClientEvents),
	invariantRuns: many(invariantRuns),
	promotions_createdBy: many(promotions, {
		relationName: "promotions_createdBy_users_id"
	}),
	promotions_updatedBy: many(promotions, {
		relationName: "promotions_updatedBy_users_id"
	}),
	voucherCampaigns_createdBy: many(voucherCampaigns, {
		relationName: "voucherCampaigns_createdBy_users_id"
	}),
	voucherCampaigns_updatedBy: many(voucherCampaigns, {
		relationName: "voucherCampaigns_updatedBy_users_id"
	}),
	orders_createdBy: many(orders, {
		relationName: "orders_createdBy_users_id"
	}),
	orders_soldBy: many(orders, {
		relationName: "orders_soldBy_users_id"
	}),
	orders_updatedBy: many(orders, {
		relationName: "orders_updatedBy_users_id"
	}),
	taxProfiles: many(taxProfiles),
	taxCategoryGroups: many(taxCategoryGroups),
	taxDeclarations_createdBy: many(taxDeclarations, {
		relationName: "taxDeclarations_createdBy_users_id"
	}),
	taxDeclarations_submittedBy: many(taxDeclarations, {
		relationName: "taxDeclarations_submittedBy_users_id"
	}),
	einvoiceAccounts_createdBy: many(einvoiceAccounts, {
		relationName: "einvoiceAccounts_createdBy_users_id"
	}),
	einvoiceAccounts_updatedBy: many(einvoiceAccounts, {
		relationName: "einvoiceAccounts_updatedBy_users_id"
	}),
	einvoiceDocuments: many(einvoiceDocuments),
	employees_createdBy: many(employees, {
		relationName: "employees_createdBy_users_id"
	}),
	employees_userId: many(employees, {
		relationName: "employees_userId_users_id"
	}),
	workSchedules: many(workSchedules),
	attendances: many(attendances),
	paysheets_cancelledBy: many(paysheets, {
		relationName: "paysheets_cancelledBy_users_id"
	}),
	paysheets_createdBy: many(paysheets, {
		relationName: "paysheets_createdBy_users_id"
	}),
	paysheets_lockedBy: many(paysheets, {
		relationName: "paysheets_lockedBy_users_id"
	}),
	fundBranchTransfers_cancelledBy: many(fundBranchTransfers, {
		relationName: "fundBranchTransfers_cancelledBy_users_id"
	}),
	fundBranchTransfers_receivedBy: many(fundBranchTransfers, {
		relationName: "fundBranchTransfers_receivedBy_users_id"
	}),
	fundBranchTransfers_sentBy: many(fundBranchTransfers, {
		relationName: "fundBranchTransfers_sentBy_users_id"
	}),
	userProductGroupScopes: many(userProductGroupScopes),
	userCustomerStaffScopes_targetUserId: many(userCustomerStaffScopes, {
		relationName: "userCustomerStaffScopes_targetUserId_users_id"
	}),
	userCustomerStaffScopes_userId: many(userCustomerStaffScopes, {
		relationName: "userCustomerStaffScopes_userId_users_id"
	}),
	cashFundUsers: many(cashFundUsers),
	userBranchRoles: many(userBranchRoles),
	userDevicePrefs: many(userDevicePrefs),
	userPermissionOverrides: many(userPermissionOverrides),
	postedDocuments_cancelledBy: many(postedDocuments, {
		relationName: "postedDocuments_cancelledBy_users_id"
	}),
	postedDocuments_createdBy: many(postedDocuments, {
		relationName: "postedDocuments_createdBy_users_id"
	}),
}));

export const branchesRelations = relations(branches, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [branches.createdBy],
		references: [users.id],
		relationName: "branches_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [branches.updatedBy],
		references: [users.id],
		relationName: "branches_updatedBy_users_id"
	}),
	warehouses: many(warehouses),
	devices: many(devices),
	settings: many(settings),
	purchaseOrders: many(purchaseOrders),
	notifications: many(notifications),
	printTemplates: many(printTemplates),
	customers: many(customers),
	suppliers: many(suppliers),
	cashFunds: many(cashFunds),
	shifts: many(shifts),
	cashDocs: many(cashDocs),
	paymentDiscounts: many(paymentDiscounts),
	purchaseReceipts: many(purchaseReceipts),
	debtAdjustments: many(debtAdjustments),
	purchaseReturns: many(purchaseReturns),
	invoices: many(invoices),
	salesReturns: many(salesReturns),
	stocktakes: many(stocktakes),
	disposals: many(disposals),
	internalIssues: many(internalIssues),
	transfers_branchId: many(transfers, {
		relationName: "transfers_branchId_branches_id"
	}),
	transfers_toBranchId: many(transfers, {
		relationName: "transfers_toBranchId_branches_id"
	}),
	negativeStockAlerts: many(negativeStockAlerts),
	syncSessions: many(syncSessions),
	offlineInvoiceIssues: many(offlineInvoiceIssues),
	debtAllocations: many(debtAllocations),
	stockMovements: many(stockMovements),
	partnerLedgers: many(partnerLedger),
	customerStats: many(customerStats),
	supplierStats: many(supplierStats),
	cashVouchers: many(cashVouchers),
	costRecalcQueues: many(costRecalcQueue),
	pointLedgers: many(pointLedger),
	postedDocMetrics: many(postedDocMetrics),
	customerSaleEntries: many(customerSaleEntries),
	orders: many(orders),
	taxProfiles: many(taxProfiles),
	taxDeclarations: many(taxDeclarations),
	einvoiceDocuments: many(einvoiceDocuments),
	employees: many(employees),
	workShifts: many(workShifts),
	workSchedules: many(workSchedules),
	attendances: many(attendances),
	paysheets: many(paysheets),
	fundBranchTransfers_fromBranchId: many(fundBranchTransfers, {
		relationName: "fundBranchTransfers_fromBranchId_branches_id"
	}),
	fundBranchTransfers_toBranchId: many(fundBranchTransfers, {
		relationName: "fundBranchTransfers_toBranchId_branches_id"
	}),
	purchaseCostTypeBranches: many(purchaseCostTypeBranches),
	employeeBranches: many(employeeBranches),
	productShelves: many(productShelves),
	cashFundBranches: many(cashFundBranches),
	userBranchRoles: many(userBranchRoles),
	productBranchStatuses: many(productBranchStatus),
	userPermissionOverrides: many(userPermissionOverrides),
	fundDailies: many(fundDaily),
	dailyBranchMetrics: many(dailyBranchMetrics),
	stockBalances: many(stockBalances),
	branchCosts: many(branchCosts),
	openDebtItems: many(openDebtItems),
	postedDocuments: many(postedDocuments),
	dailyProductStats: many(dailyProductStats),
}));

export const warehousesRelations = relations(warehouses, ({one, many}) => ({
	branch: one(branches, {
		fields: [warehouses.branchId],
		references: [branches.id]
	}),
	user_createdBy: one(users, {
		fields: [warehouses.createdBy],
		references: [users.id],
		relationName: "warehouses_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [warehouses.updatedBy],
		references: [users.id],
		relationName: "warehouses_updatedBy_users_id"
	}),
	productSerials: many(productSerials),
	purchaseReceipts: many(purchaseReceipts),
	purchaseReturns: many(purchaseReturns),
	invoices: many(invoices),
	salesReturns: many(salesReturns),
	stocktakes: many(stocktakes),
	disposals: many(disposals),
	internalIssues: many(internalIssues),
	transfers_fromWarehouseId: many(transfers, {
		relationName: "transfers_fromWarehouseId_warehouses_id"
	}),
	transfers_toWarehouseId: many(transfers, {
		relationName: "transfers_toWarehouseId_warehouses_id"
	}),
	negativeStockAlerts: many(negativeStockAlerts),
	lotBalances: many(lotBalances),
	stockMovements: many(stockMovements),
	docLineSerials_fromWarehouseId: many(docLineSerials, {
		relationName: "docLineSerials_fromWarehouseId_warehouses_id"
	}),
	docLineSerials_toWarehouseId: many(docLineSerials, {
		relationName: "docLineSerials_toWarehouseId_warehouses_id"
	}),
	orders: many(orders),
	stockBalances: many(stockBalances),
}));

export const rolesRelations = relations(roles, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [roles.createdBy],
		references: [users.id],
		relationName: "roles_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [roles.updatedBy],
		references: [users.id],
		relationName: "roles_updatedBy_users_id"
	}),
	rolePermissions: many(rolePermissions),
	userBranchRoles: many(userBranchRoles),
}));

export const userAccessWindowsRelations = relations(userAccessWindows, ({one}) => ({
	user: one(users, {
		fields: [userAccessWindows.userId],
		references: [users.id]
	}),
}));

export const devicesRelations = relations(devices, ({one, many}) => ({
	branch: one(branches, {
		fields: [devices.branchId],
		references: [branches.id]
	}),
	user_createdBy: one(users, {
		fields: [devices.createdBy],
		references: [users.id],
		relationName: "devices_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [devices.updatedBy],
		references: [users.id],
		relationName: "devices_updatedBy_users_id"
	}),
	sessions: many(sessions),
	shifts: many(shifts),
	invoices: many(invoices),
	negativeStockAlerts: many(negativeStockAlerts),
	syncSessions: many(syncSessions),
	offlineInvoiceIssues: many(offlineInvoiceIssues),
	processedClientEvents: many(processedClientEvents),
	userDevicePrefs: many(userDevicePrefs),
	deviceSyncCursors: many(deviceSyncCursors),
}));

export const sessionsRelations = relations(sessions, ({one}) => ({
	device: one(devices, {
		fields: [sessions.deviceId],
		references: [devices.id]
	}),
	user: one(users, {
		fields: [sessions.userId],
		references: [users.id]
	}),
}));

export const settingsRelations = relations(settings, ({one}) => ({
	branch: one(branches, {
		fields: [settings.branchId],
		references: [branches.id]
	}),
	user_createdBy: one(users, {
		fields: [settings.createdBy],
		references: [users.id],
		relationName: "settings_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [settings.updatedBy],
		references: [users.id],
		relationName: "settings_updatedBy_users_id"
	}),
}));

export const purchaseOrdersRelations = relations(purchaseOrders, ({one, many}) => ({
	branch: one(branches, {
		fields: [purchaseOrders.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [purchaseOrders.cancelledBy],
		references: [users.id],
		relationName: "purchaseOrders_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [purchaseOrders.createdBy],
		references: [users.id],
		relationName: "purchaseOrders_createdBy_users_id"
	}),
	supplier: one(suppliers, {
		fields: [purchaseOrders.supplierId],
		references: [suppliers.id]
	}),
	user_updatedBy: one(users, {
		fields: [purchaseOrders.updatedBy],
		references: [users.id],
		relationName: "purchaseOrders_updatedBy_users_id"
	}),
	purchaseOrderLines: many(purchaseOrderLines),
	purchaseReceipts: many(purchaseReceipts),
}));

export const suppliersRelations = relations(suppliers, ({one, many}) => ({
	purchaseOrders: many(purchaseOrders),
	branch: one(branches, {
		fields: [suppliers.branchId],
		references: [branches.id]
	}),
	user_createdBy: one(users, {
		fields: [suppliers.createdBy],
		references: [users.id],
		relationName: "suppliers_createdBy_users_id"
	}),
	supplierGroup: one(supplierGroups, {
		fields: [suppliers.groupId],
		references: [supplierGroups.id]
	}),
	user_updatedBy: one(users, {
		fields: [suppliers.updatedBy],
		references: [users.id],
		relationName: "suppliers_updatedBy_users_id"
	}),
	purchaseReceipts: many(purchaseReceipts),
	purchaseReturns: many(purchaseReturns),
	supplierStats: many(supplierStats),
}));

export const purchaseOrderLinesRelations = relations(purchaseOrderLines, ({one}) => ({
	purchaseOrder: one(purchaseOrders, {
		fields: [purchaseOrderLines.orderId],
		references: [purchaseOrders.id]
	}),
	product: one(products, {
		fields: [purchaseOrderLines.productId],
		references: [products.id]
	}),
}));

export const productsRelations = relations(products, ({one, many}) => ({
	purchaseOrderLines: many(purchaseOrderLines),
	brand: one(brands, {
		fields: [products.brandId],
		references: [brands.id]
	}),
	category: one(categories, {
		fields: [products.categoryId],
		references: [categories.id]
	}),
	user_createdBy: one(users, {
		fields: [products.createdBy],
		references: [users.id],
		relationName: "products_createdBy_users_id"
	}),
	product_masterProductId: one(products, {
		fields: [products.masterProductId],
		references: [products.id],
		relationName: "products_masterProductId_products_id"
	}),
	products_masterProductId: many(products, {
		relationName: "products_masterProductId_products_id"
	}),
	product_masterUnitId: one(products, {
		fields: [products.masterUnitId],
		references: [products.id],
		relationName: "products_masterUnitId_products_id"
	}),
	products_masterUnitId: many(products, {
		relationName: "products_masterUnitId_products_id"
	}),
	user_updatedBy: one(users, {
		fields: [products.updatedBy],
		references: [users.id],
		relationName: "products_updatedBy_users_id"
	}),
	productBarcodes: many(productBarcodes),
	productAttributes: many(productAttributes),
	productImages: many(productImages),
	productFormulas_componentId: many(productFormulas, {
		relationName: "productFormulas_componentId_products_id"
	}),
	productFormulas_productId: many(productFormulas, {
		relationName: "productFormulas_productId_products_id"
	}),
	priceHistories: many(priceHistory),
	productLots: many(productLots),
	productSerials: many(productSerials),
	purchaseReceiptLines_baseProductId: many(purchaseReceiptLines, {
		relationName: "purchaseReceiptLines_baseProductId_products_id"
	}),
	purchaseReceiptLines_productId: many(purchaseReceiptLines, {
		relationName: "purchaseReceiptLines_productId_products_id"
	}),
	purchaseReturnLines_baseProductId: many(purchaseReturnLines, {
		relationName: "purchaseReturnLines_baseProductId_products_id"
	}),
	purchaseReturnLines_productId: many(purchaseReturnLines, {
		relationName: "purchaseReturnLines_productId_products_id"
	}),
	invoiceLines_baseProductId: many(invoiceLines, {
		relationName: "invoiceLines_baseProductId_products_id"
	}),
	invoiceLines_productId: many(invoiceLines, {
		relationName: "invoiceLines_productId_products_id"
	}),
	invoiceLineComponents: many(invoiceLineComponents),
	salesReturnLines_baseProductId: many(salesReturnLines, {
		relationName: "salesReturnLines_baseProductId_products_id"
	}),
	salesReturnLines_productId: many(salesReturnLines, {
		relationName: "salesReturnLines_productId_products_id"
	}),
	salesReturnLineComponents: many(salesReturnLineComponents),
	stocktakeLines: many(stocktakeLines),
	disposalLines_baseProductId: many(disposalLines, {
		relationName: "disposalLines_baseProductId_products_id"
	}),
	disposalLines_productId: many(disposalLines, {
		relationName: "disposalLines_productId_products_id"
	}),
	internalIssueLines_baseProductId: many(internalIssueLines, {
		relationName: "internalIssueLines_baseProductId_products_id"
	}),
	internalIssueLines_productId: many(internalIssueLines, {
		relationName: "internalIssueLines_productId_products_id"
	}),
	negativeStockAlerts: many(negativeStockAlerts),
	transferLines_baseProductId: many(transferLines, {
		relationName: "transferLines_baseProductId_products_id"
	}),
	transferLines_productId: many(transferLines, {
		relationName: "transferLines_productId_products_id"
	}),
	lotBalances: many(lotBalances),
	stockMovements: many(stockMovements),
	costRecalcQueues: many(costRecalcQueue),
	postedDocMetrics: many(postedDocMetrics),
	docLineSerials: many(docLineSerials),
	orderLines: many(orderLines),
	commissionTableItems: many(commissionTableItems),
	productShelves: many(productShelves),
	productBranchStatuses: many(productBranchStatus),
	priceBookItems: many(priceBookItems),
	stockBalances: many(stockBalances),
	branchCosts: many(branchCosts),
	dailyProductStats: many(dailyProductStats),
}));

export const notificationsRelations = relations(notifications, ({one}) => ({
	branch: one(branches, {
		fields: [notifications.branchId],
		references: [branches.id]
	}),
	user: one(users, {
		fields: [notifications.userId],
		references: [users.id]
	}),
}));

export const printTemplatesRelations = relations(printTemplates, ({one}) => ({
	branch: one(branches, {
		fields: [printTemplates.branchId],
		references: [branches.id]
	}),
	user_createdBy: one(users, {
		fields: [printTemplates.createdBy],
		references: [users.id],
		relationName: "printTemplates_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [printTemplates.updatedBy],
		references: [users.id],
		relationName: "printTemplates_updatedBy_users_id"
	}),
}));

export const categoriesRelations = relations(categories, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [categories.createdBy],
		references: [users.id],
		relationName: "categories_createdBy_users_id"
	}),
	category: one(categories, {
		fields: [categories.parentId],
		references: [categories.id],
		relationName: "categories_parentId_categories_id"
	}),
	categories: many(categories, {
		relationName: "categories_parentId_categories_id"
	}),
	user_updatedBy: one(users, {
		fields: [categories.updatedBy],
		references: [users.id],
		relationName: "categories_updatedBy_users_id"
	}),
	products: many(products),
	taxCategoryGroups: many(taxCategoryGroups),
	commissionTableItems: many(commissionTableItems),
	userProductGroupScopes: many(userProductGroupScopes),
}));

export const shelvesRelations = relations(shelves, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [shelves.createdBy],
		references: [users.id],
		relationName: "shelves_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [shelves.updatedBy],
		references: [users.id],
		relationName: "shelves_updatedBy_users_id"
	}),
	productShelves: many(productShelves),
}));

export const brandsRelations = relations(brands, ({one, many}) => ({
	products: many(products),
	user_createdBy: one(users, {
		fields: [brands.createdBy],
		references: [users.id],
		relationName: "brands_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [brands.updatedBy],
		references: [users.id],
		relationName: "brands_updatedBy_users_id"
	}),
}));

export const productBarcodesRelations = relations(productBarcodes, ({one}) => ({
	product: one(products, {
		fields: [productBarcodes.productId],
		references: [products.id]
	}),
}));

export const productAttributesRelations = relations(productAttributes, ({one}) => ({
	product: one(products, {
		fields: [productAttributes.productId],
		references: [products.id]
	}),
}));

export const productImagesRelations = relations(productImages, ({one}) => ({
	product: one(products, {
		fields: [productImages.productId],
		references: [products.id]
	}),
}));

export const productFormulasRelations = relations(productFormulas, ({one}) => ({
	product_componentId: one(products, {
		fields: [productFormulas.componentId],
		references: [products.id],
		relationName: "productFormulas_componentId_products_id"
	}),
	product_productId: one(products, {
		fields: [productFormulas.productId],
		references: [products.id],
		relationName: "productFormulas_productId_products_id"
	}),
}));

export const priceBooksRelations = relations(priceBooks, ({one, many}) => ({
	priceBook: one(priceBooks, {
		fields: [priceBooks.basePriceBookId],
		references: [priceBooks.id],
		relationName: "priceBooks_basePriceBookId_priceBooks_id"
	}),
	priceBooks: many(priceBooks, {
		relationName: "priceBooks_basePriceBookId_priceBooks_id"
	}),
	user_createdBy: one(users, {
		fields: [priceBooks.createdBy],
		references: [users.id],
		relationName: "priceBooks_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [priceBooks.updatedBy],
		references: [users.id],
		relationName: "priceBooks_updatedBy_users_id"
	}),
	priceBookScopes: many(priceBookScopes),
	priceHistories: many(priceHistory),
	invoices: many(invoices),
	orders: many(orders),
	priceBookItems: many(priceBookItems),
	userDevicePrefs: many(userDevicePrefs),
}));

export const customersRelations = relations(customers, ({one, many}) => ({
	branch: one(branches, {
		fields: [customers.branchId],
		references: [branches.id]
	}),
	user_createdBy: one(users, {
		fields: [customers.createdBy],
		references: [users.id],
		relationName: "customers_createdBy_users_id"
	}),
	customer: one(customers, {
		fields: [customers.mergedIntoId],
		references: [customers.id],
		relationName: "customers_mergedIntoId_customers_id"
	}),
	customers: many(customers, {
		relationName: "customers_mergedIntoId_customers_id"
	}),
	user_ownerUserId: one(users, {
		fields: [customers.ownerUserId],
		references: [users.id],
		relationName: "customers_ownerUserId_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [customers.updatedBy],
		references: [users.id],
		relationName: "customers_updatedBy_users_id"
	}),
	invoices: many(invoices),
	salesReturns: many(salesReturns),
	customerStats: many(customerStats),
	pointLedgers: many(pointLedger),
	customerSaleEntries: many(customerSaleEntries),
	orders: many(orders),
	customerGroupMembers: many(customerGroupMembers),
}));

export const priceBookScopesRelations = relations(priceBookScopes, ({one}) => ({
	priceBook: one(priceBooks, {
		fields: [priceBookScopes.priceBookId],
		references: [priceBooks.id]
	}),
}));

export const priceHistoryRelations = relations(priceHistory, ({one}) => ({
	user: one(users, {
		fields: [priceHistory.changedBy],
		references: [users.id]
	}),
	priceBook: one(priceBooks, {
		fields: [priceHistory.priceBookId],
		references: [priceBooks.id]
	}),
	product: one(products, {
		fields: [priceHistory.productId],
		references: [products.id]
	}),
}));

export const productLotsRelations = relations(productLots, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [productLots.createdBy],
		references: [users.id],
		relationName: "productLots_createdBy_users_id"
	}),
	product: one(products, {
		fields: [productLots.productId],
		references: [products.id]
	}),
	user_updatedBy: one(users, {
		fields: [productLots.updatedBy],
		references: [users.id],
		relationName: "productLots_updatedBy_users_id"
	}),
	purchaseReceiptLines: many(purchaseReceiptLines),
	purchaseReturnLines: many(purchaseReturnLines),
	invoiceLines: many(invoiceLines),
	salesReturnLines: many(salesReturnLines),
	stocktakeLines: many(stocktakeLines),
	disposalLines: many(disposalLines),
	internalIssueLines: many(internalIssueLines),
	transferLines: many(transferLines),
	lotBalances: many(lotBalances),
	stockMovements: many(stockMovements),
}));

export const productSerialsRelations = relations(productSerials, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [productSerials.createdBy],
		references: [users.id],
		relationName: "productSerials_createdBy_users_id"
	}),
	product: one(products, {
		fields: [productSerials.productId],
		references: [products.id]
	}),
	user_updatedBy: one(users, {
		fields: [productSerials.updatedBy],
		references: [users.id],
		relationName: "productSerials_updatedBy_users_id"
	}),
	warehouse: one(warehouses, {
		fields: [productSerials.warehouseId],
		references: [warehouses.id]
	}),
	stockMovements: many(stockMovements),
}));

export const customerGroupsRelations = relations(customerGroups, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [customerGroups.createdBy],
		references: [users.id],
		relationName: "customerGroups_createdBy_users_id"
	}),
	user_ownerUserId: one(users, {
		fields: [customerGroups.ownerUserId],
		references: [users.id],
		relationName: "customerGroups_ownerUserId_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [customerGroups.updatedBy],
		references: [users.id],
		relationName: "customerGroups_updatedBy_users_id"
	}),
	customerGroupMembers: many(customerGroupMembers),
}));

export const supplierGroupsRelations = relations(supplierGroups, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [supplierGroups.createdBy],
		references: [users.id],
		relationName: "supplierGroups_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [supplierGroups.updatedBy],
		references: [users.id],
		relationName: "supplierGroups_updatedBy_users_id"
	}),
	suppliers: many(suppliers),
}));

export const cashFundsRelations = relations(cashFunds, ({one, many}) => ({
	branch: one(branches, {
		fields: [cashFunds.branchId],
		references: [branches.id]
	}),
	user_createdBy: one(users, {
		fields: [cashFunds.createdBy],
		references: [users.id],
		relationName: "cashFunds_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [cashFunds.updatedBy],
		references: [users.id],
		relationName: "cashFunds_updatedBy_users_id"
	}),
	cashDocs: many(cashDocs),
	purchaseReceipts: many(purchaseReceipts),
	purchaseReturns: many(purchaseReturns),
	invoicePayments: many(invoicePayments),
	cashVouchers: many(cashVouchers),
	orders: many(orders),
	fundBranchTransfers_fromFundId: many(fundBranchTransfers, {
		relationName: "fundBranchTransfers_fromFundId_cashFunds_id"
	}),
	fundBranchTransfers_toFundId: many(fundBranchTransfers, {
		relationName: "fundBranchTransfers_toFundId_cashFunds_id"
	}),
	cashFundBranches: many(cashFundBranches),
	cashFundUsers: many(cashFundUsers),
	fundDailies: many(fundDaily),
}));

export const cashVoucherTypesRelations = relations(cashVoucherTypes, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [cashVoucherTypes.createdBy],
		references: [users.id],
		relationName: "cashVoucherTypes_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [cashVoucherTypes.updatedBy],
		references: [users.id],
		relationName: "cashVoucherTypes_updatedBy_users_id"
	}),
	cashDocs: many(cashDocs),
	cashVouchers: many(cashVouchers),
}));

export const saleChannelsRelations = relations(saleChannels, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [saleChannels.createdBy],
		references: [users.id],
		relationName: "saleChannels_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [saleChannels.updatedBy],
		references: [users.id],
		relationName: "saleChannels_updatedBy_users_id"
	}),
	invoices: many(invoices),
	orders: many(orders),
}));

export const shiftsRelations = relations(shifts, ({one, many}) => ({
	branch: one(branches, {
		fields: [shifts.branchId],
		references: [branches.id]
	}),
	user_confirmedBy: one(users, {
		fields: [shifts.confirmedBy],
		references: [users.id],
		relationName: "shifts_confirmedBy_users_id"
	}),
	device: one(devices, {
		fields: [shifts.deviceId],
		references: [devices.id]
	}),
	user_userId: one(users, {
		fields: [shifts.userId],
		references: [users.id],
		relationName: "shifts_userId_users_id"
	}),
	cashDocs: many(cashDocs),
	invoices: many(invoices),
	salesReturns: many(salesReturns),
	cashVouchers: many(cashVouchers),
	shiftCashCounts: many(shiftCashCounts),
	shiftTotals: many(shiftTotals),
}));

export const cashDocsRelations = relations(cashDocs, ({one, many}) => ({
	branch: one(branches, {
		fields: [cashDocs.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [cashDocs.cancelledBy],
		references: [users.id],
		relationName: "cashDocs_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [cashDocs.createdBy],
		references: [users.id],
		relationName: "cashDocs_createdBy_users_id"
	}),
	cashFund: one(cashFunds, {
		fields: [cashDocs.fundId],
		references: [cashFunds.id]
	}),
	cashDoc: one(cashDocs, {
		fields: [cashDocs.linkedDocId],
		references: [cashDocs.id],
		relationName: "cashDocs_linkedDocId_cashDocs_id"
	}),
	cashDocs: many(cashDocs, {
		relationName: "cashDocs_linkedDocId_cashDocs_id"
	}),
	shift: one(shifts, {
		fields: [cashDocs.shiftId],
		references: [shifts.id]
	}),
	cashVoucherType: one(cashVoucherTypes, {
		fields: [cashDocs.voucherTypeId],
		references: [cashVoucherTypes.id]
	}),
	cashDocAllocations: many(cashDocAllocations),
	fundBranchTransfers: many(fundBranchTransfers),
}));

export const cashDocAllocationsRelations = relations(cashDocAllocations, ({one}) => ({
	cashDoc: one(cashDocs, {
		fields: [cashDocAllocations.cashDocId],
		references: [cashDocs.id]
	}),
}));

export const paymentDiscountsRelations = relations(paymentDiscounts, ({one}) => ({
	branch: one(branches, {
		fields: [paymentDiscounts.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [paymentDiscounts.cancelledBy],
		references: [users.id],
		relationName: "paymentDiscounts_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [paymentDiscounts.createdBy],
		references: [users.id],
		relationName: "paymentDiscounts_createdBy_users_id"
	}),
}));

export const purchaseCostTypesRelations = relations(purchaseCostTypes, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [purchaseCostTypes.createdBy],
		references: [users.id],
		relationName: "purchaseCostTypes_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [purchaseCostTypes.updatedBy],
		references: [users.id],
		relationName: "purchaseCostTypes_updatedBy_users_id"
	}),
	purchaseReceiptCosts: many(purchaseReceiptCosts),
	purchaseCostTypeBranches: many(purchaseCostTypeBranches),
}));

export const purchaseReceiptCostsRelations = relations(purchaseReceiptCosts, ({one}) => ({
	purchaseCostType: one(purchaseCostTypes, {
		fields: [purchaseReceiptCosts.costTypeId],
		references: [purchaseCostTypes.id]
	}),
	purchaseReceipt: one(purchaseReceipts, {
		fields: [purchaseReceiptCosts.receiptId],
		references: [purchaseReceipts.id]
	}),
}));

export const purchaseReceiptsRelations = relations(purchaseReceipts, ({one, many}) => ({
	purchaseReceiptCosts: many(purchaseReceiptCosts),
	branch: one(branches, {
		fields: [purchaseReceipts.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [purchaseReceipts.cancelledBy],
		references: [users.id],
		relationName: "purchaseReceipts_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [purchaseReceipts.createdBy],
		references: [users.id],
		relationName: "purchaseReceipts_createdBy_users_id"
	}),
	cashFund: one(cashFunds, {
		fields: [purchaseReceipts.paidFundId],
		references: [cashFunds.id]
	}),
	purchaseOrder: one(purchaseOrders, {
		fields: [purchaseReceipts.purchaseOrderId],
		references: [purchaseOrders.id]
	}),
	user_receivedBy: one(users, {
		fields: [purchaseReceipts.receivedBy],
		references: [users.id],
		relationName: "purchaseReceipts_receivedBy_users_id"
	}),
	supplier: one(suppliers, {
		fields: [purchaseReceipts.supplierId],
		references: [suppliers.id]
	}),
	warehouse: one(warehouses, {
		fields: [purchaseReceipts.warehouseId],
		references: [warehouses.id]
	}),
	purchaseReceiptLines: many(purchaseReceiptLines),
	purchaseReceiptVersions: many(purchaseReceiptVersions),
	purchaseReturns: many(purchaseReturns),
}));

export const debtAdjustmentsRelations = relations(debtAdjustments, ({one}) => ({
	branch: one(branches, {
		fields: [debtAdjustments.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [debtAdjustments.cancelledBy],
		references: [users.id],
		relationName: "debtAdjustments_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [debtAdjustments.createdBy],
		references: [users.id],
		relationName: "debtAdjustments_createdBy_users_id"
	}),
}));

export const purchaseReceiptLinesRelations = relations(purchaseReceiptLines, ({one, many}) => ({
	product_baseProductId: one(products, {
		fields: [purchaseReceiptLines.baseProductId],
		references: [products.id],
		relationName: "purchaseReceiptLines_baseProductId_products_id"
	}),
	productLot: one(productLots, {
		fields: [purchaseReceiptLines.lotId],
		references: [productLots.id]
	}),
	product_productId: one(products, {
		fields: [purchaseReceiptLines.productId],
		references: [products.id],
		relationName: "purchaseReceiptLines_productId_products_id"
	}),
	purchaseReceipt: one(purchaseReceipts, {
		fields: [purchaseReceiptLines.receiptId],
		references: [purchaseReceipts.id]
	}),
	purchaseReturnLines: many(purchaseReturnLines),
}));

export const purchaseReceiptVersionsRelations = relations(purchaseReceiptVersions, ({one}) => ({
	purchaseReceipt: one(purchaseReceipts, {
		fields: [purchaseReceiptVersions.receiptId],
		references: [purchaseReceipts.id]
	}),
	user: one(users, {
		fields: [purchaseReceiptVersions.replacedBy],
		references: [users.id]
	}),
}));

export const purchaseReturnsRelations = relations(purchaseReturns, ({one, many}) => ({
	branch: one(branches, {
		fields: [purchaseReturns.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [purchaseReturns.cancelledBy],
		references: [users.id],
		relationName: "purchaseReturns_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [purchaseReturns.createdBy],
		references: [users.id],
		relationName: "purchaseReturns_createdBy_users_id"
	}),
	cashFund: one(cashFunds, {
		fields: [purchaseReturns.paidFundId],
		references: [cashFunds.id]
	}),
	purchaseReceipt: one(purchaseReceipts, {
		fields: [purchaseReturns.purchaseReceiptId],
		references: [purchaseReceipts.id]
	}),
	user_returnedBy: one(users, {
		fields: [purchaseReturns.returnedBy],
		references: [users.id],
		relationName: "purchaseReturns_returnedBy_users_id"
	}),
	supplier: one(suppliers, {
		fields: [purchaseReturns.supplierId],
		references: [suppliers.id]
	}),
	warehouse: one(warehouses, {
		fields: [purchaseReturns.warehouseId],
		references: [warehouses.id]
	}),
	purchaseReturnLines: many(purchaseReturnLines),
}));

export const purchaseReturnLinesRelations = relations(purchaseReturnLines, ({one}) => ({
	product_baseProductId: one(products, {
		fields: [purchaseReturnLines.baseProductId],
		references: [products.id],
		relationName: "purchaseReturnLines_baseProductId_products_id"
	}),
	productLot: one(productLots, {
		fields: [purchaseReturnLines.lotId],
		references: [productLots.id]
	}),
	product_productId: one(products, {
		fields: [purchaseReturnLines.productId],
		references: [products.id],
		relationName: "purchaseReturnLines_productId_products_id"
	}),
	purchaseReceiptLine: one(purchaseReceiptLines, {
		fields: [purchaseReturnLines.purchaseReceiptLineId],
		references: [purchaseReceiptLines.id]
	}),
	purchaseReturn: one(purchaseReturns, {
		fields: [purchaseReturnLines.returnId],
		references: [purchaseReturns.id]
	}),
}));

export const surchargeTypesRelations = relations(surchargeTypes, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [surchargeTypes.createdBy],
		references: [users.id],
		relationName: "surchargeTypes_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [surchargeTypes.updatedBy],
		references: [users.id],
		relationName: "surchargeTypes_updatedBy_users_id"
	}),
	invoiceSurcharges: many(invoiceSurcharges),
	salesReturnSurcharges: many(salesReturnSurcharges),
}));

export const invoicesRelations = relations(invoices, ({one, many}) => ({
	branch: one(branches, {
		fields: [invoices.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [invoices.cancelledBy],
		references: [users.id],
		relationName: "invoices_cancelledBy_users_id"
	}),
	user_cashierId: one(users, {
		fields: [invoices.cashierId],
		references: [users.id],
		relationName: "invoices_cashierId_users_id"
	}),
	user_createdBy: one(users, {
		fields: [invoices.createdBy],
		references: [users.id],
		relationName: "invoices_createdBy_users_id"
	}),
	customer: one(customers, {
		fields: [invoices.customerId],
		references: [customers.id]
	}),
	device: one(devices, {
		fields: [invoices.deviceId],
		references: [devices.id]
	}),
	order: one(orders, {
		fields: [invoices.orderId],
		references: [orders.id]
	}),
	priceBook: one(priceBooks, {
		fields: [invoices.priceBookId],
		references: [priceBooks.id]
	}),
	promotion: one(promotions, {
		fields: [invoices.promotionId],
		references: [promotions.id]
	}),
	invoice_replacedByDocId: one(invoices, {
		fields: [invoices.replacedByDocId],
		references: [invoices.id],
		relationName: "invoices_replacedByDocId_invoices_id"
	}),
	invoices_replacedByDocId: many(invoices, {
		relationName: "invoices_replacedByDocId_invoices_id"
	}),
	invoice_replacesDocId: one(invoices, {
		fields: [invoices.replacesDocId],
		references: [invoices.id],
		relationName: "invoices_replacesDocId_invoices_id"
	}),
	invoices_replacesDocId: many(invoices, {
		relationName: "invoices_replacesDocId_invoices_id"
	}),
	saleChannel: one(saleChannels, {
		fields: [invoices.saleChannelId],
		references: [saleChannels.id]
	}),
	shift: one(shifts, {
		fields: [invoices.shiftId],
		references: [shifts.id]
	}),
	user_soldBy: one(users, {
		fields: [invoices.soldBy],
		references: [users.id],
		relationName: "invoices_soldBy_users_id"
	}),
	warehouse: one(warehouses, {
		fields: [invoices.warehouseId],
		references: [warehouses.id]
	}),
	invoiceLines: many(invoiceLines),
	invoicePayments: many(invoicePayments),
	invoiceSurcharges: many(invoiceSurcharges),
	salesReturns_exchangeInvoiceId: many(salesReturns, {
		relationName: "salesReturns_exchangeInvoiceId_invoices_id"
	}),
	salesReturns_invoiceId: many(salesReturns, {
		relationName: "salesReturns_invoiceId_invoices_id"
	}),
	negativeStockAlerts: many(negativeStockAlerts),
	offlineInvoiceIssues: many(offlineInvoiceIssues),
	vouchers: many(vouchers),
	einvoiceDocuments: many(einvoiceDocuments),
}));

export const ordersRelations = relations(orders, ({one, many}) => ({
	invoices: many(invoices),
	branch: one(branches, {
		fields: [orders.branchId],
		references: [branches.id]
	}),
	user_createdBy: one(users, {
		fields: [orders.createdBy],
		references: [users.id],
		relationName: "orders_createdBy_users_id"
	}),
	customer: one(customers, {
		fields: [orders.customerId],
		references: [customers.id]
	}),
	cashFund: one(cashFunds, {
		fields: [orders.depositFundId],
		references: [cashFunds.id]
	}),
	priceBook: one(priceBooks, {
		fields: [orders.priceBookId],
		references: [priceBooks.id]
	}),
	saleChannel: one(saleChannels, {
		fields: [orders.saleChannelId],
		references: [saleChannels.id]
	}),
	user_soldBy: one(users, {
		fields: [orders.soldBy],
		references: [users.id],
		relationName: "orders_soldBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [orders.updatedBy],
		references: [users.id],
		relationName: "orders_updatedBy_users_id"
	}),
	warehouse: one(warehouses, {
		fields: [orders.warehouseId],
		references: [warehouses.id]
	}),
	orderLines: many(orderLines),
}));

export const promotionsRelations = relations(promotions, ({one, many}) => ({
	invoices: many(invoices),
	user_createdBy: one(users, {
		fields: [promotions.createdBy],
		references: [users.id],
		relationName: "promotions_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [promotions.updatedBy],
		references: [users.id],
		relationName: "promotions_updatedBy_users_id"
	}),
	orderLines: many(orderLines),
}));

export const invoiceLinesRelations = relations(invoiceLines, ({one, many}) => ({
	product_baseProductId: one(products, {
		fields: [invoiceLines.baseProductId],
		references: [products.id],
		relationName: "invoiceLines_baseProductId_products_id"
	}),
	invoice: one(invoices, {
		fields: [invoiceLines.invoiceId],
		references: [invoices.id]
	}),
	productLot: one(productLots, {
		fields: [invoiceLines.lotId],
		references: [productLots.id]
	}),
	product_productId: one(products, {
		fields: [invoiceLines.productId],
		references: [products.id],
		relationName: "invoiceLines_productId_products_id"
	}),
	invoiceLineComponents: many(invoiceLineComponents),
	salesReturnLines: many(salesReturnLines),
	negativeStockAlerts: many(negativeStockAlerts),
}));

export const invoicePaymentsRelations = relations(invoicePayments, ({one}) => ({
	cashFund: one(cashFunds, {
		fields: [invoicePayments.fundId],
		references: [cashFunds.id]
	}),
	invoice: one(invoices, {
		fields: [invoicePayments.invoiceId],
		references: [invoices.id]
	}),
	voucher: one(vouchers, {
		fields: [invoicePayments.voucherId],
		references: [vouchers.id]
	}),
}));

export const vouchersRelations = relations(vouchers, ({one, many}) => ({
	invoicePayments: many(invoicePayments),
	voucherCampaign: one(voucherCampaigns, {
		fields: [vouchers.campaignId],
		references: [voucherCampaigns.id]
	}),
	invoice: one(invoices, {
		fields: [vouchers.usedInvoiceId],
		references: [invoices.id]
	}),
}));

export const invoiceLineComponentsRelations = relations(invoiceLineComponents, ({one, many}) => ({
	product: one(products, {
		fields: [invoiceLineComponents.componentProductId],
		references: [products.id]
	}),
	invoiceLine: one(invoiceLines, {
		fields: [invoiceLineComponents.invoiceLineId],
		references: [invoiceLines.id]
	}),
	salesReturnLineComponents: many(salesReturnLineComponents),
}));

export const invoiceSurchargesRelations = relations(invoiceSurcharges, ({one}) => ({
	invoice: one(invoices, {
		fields: [invoiceSurcharges.invoiceId],
		references: [invoices.id]
	}),
	surchargeType: one(surchargeTypes, {
		fields: [invoiceSurcharges.surchargeTypeId],
		references: [surchargeTypes.id]
	}),
}));

export const salesReturnsRelations = relations(salesReturns, ({one, many}) => ({
	branch: one(branches, {
		fields: [salesReturns.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [salesReturns.cancelledBy],
		references: [users.id],
		relationName: "salesReturns_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [salesReturns.createdBy],
		references: [users.id],
		relationName: "salesReturns_createdBy_users_id"
	}),
	customer: one(customers, {
		fields: [salesReturns.customerId],
		references: [customers.id]
	}),
	invoice_exchangeInvoiceId: one(invoices, {
		fields: [salesReturns.exchangeInvoiceId],
		references: [invoices.id],
		relationName: "salesReturns_exchangeInvoiceId_invoices_id"
	}),
	invoice_invoiceId: one(invoices, {
		fields: [salesReturns.invoiceId],
		references: [invoices.id],
		relationName: "salesReturns_invoiceId_invoices_id"
	}),
	user_receivedBy: one(users, {
		fields: [salesReturns.receivedBy],
		references: [users.id],
		relationName: "salesReturns_receivedBy_users_id"
	}),
	shift: one(shifts, {
		fields: [salesReturns.shiftId],
		references: [shifts.id]
	}),
	warehouse: one(warehouses, {
		fields: [salesReturns.warehouseId],
		references: [warehouses.id]
	}),
	salesReturnLines: many(salesReturnLines),
	salesReturnSurcharges: many(salesReturnSurcharges),
}));

export const salesReturnLinesRelations = relations(salesReturnLines, ({one, many}) => ({
	product_baseProductId: one(products, {
		fields: [salesReturnLines.baseProductId],
		references: [products.id],
		relationName: "salesReturnLines_baseProductId_products_id"
	}),
	invoiceLine: one(invoiceLines, {
		fields: [salesReturnLines.invoiceLineId],
		references: [invoiceLines.id]
	}),
	productLot: one(productLots, {
		fields: [salesReturnLines.lotId],
		references: [productLots.id]
	}),
	product_productId: one(products, {
		fields: [salesReturnLines.productId],
		references: [products.id],
		relationName: "salesReturnLines_productId_products_id"
	}),
	salesReturn: one(salesReturns, {
		fields: [salesReturnLines.salesReturnId],
		references: [salesReturns.id]
	}),
	salesReturnLineComponents: many(salesReturnLineComponents),
}));

export const salesReturnLineComponentsRelations = relations(salesReturnLineComponents, ({one}) => ({
	product: one(products, {
		fields: [salesReturnLineComponents.componentProductId],
		references: [products.id]
	}),
	invoiceLineComponent: one(invoiceLineComponents, {
		fields: [salesReturnLineComponents.invoiceLineComponentId],
		references: [invoiceLineComponents.id]
	}),
	salesReturnLine: one(salesReturnLines, {
		fields: [salesReturnLineComponents.salesReturnLineId],
		references: [salesReturnLines.id]
	}),
}));

export const stocktakeLinesRelations = relations(stocktakeLines, ({one}) => ({
	user: one(users, {
		fields: [stocktakeLines.countedBy],
		references: [users.id]
	}),
	productLot: one(productLots, {
		fields: [stocktakeLines.lotId],
		references: [productLots.id]
	}),
	product: one(products, {
		fields: [stocktakeLines.productId],
		references: [products.id]
	}),
	stocktake: one(stocktakes, {
		fields: [stocktakeLines.stocktakeId],
		references: [stocktakes.id]
	}),
}));

export const stocktakesRelations = relations(stocktakes, ({one, many}) => ({
	stocktakeLines: many(stocktakeLines),
	branch: one(branches, {
		fields: [stocktakes.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [stocktakes.cancelledBy],
		references: [users.id],
		relationName: "stocktakes_cancelledBy_users_id"
	}),
	user_countedBy: one(users, {
		fields: [stocktakes.countedBy],
		references: [users.id],
		relationName: "stocktakes_countedBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [stocktakes.createdBy],
		references: [users.id],
		relationName: "stocktakes_createdBy_users_id"
	}),
	warehouse: one(warehouses, {
		fields: [stocktakes.warehouseId],
		references: [warehouses.id]
	}),
}));

export const salesReturnSurchargesRelations = relations(salesReturnSurcharges, ({one}) => ({
	salesReturn: one(salesReturns, {
		fields: [salesReturnSurcharges.salesReturnId],
		references: [salesReturns.id]
	}),
	surchargeType: one(surchargeTypes, {
		fields: [salesReturnSurcharges.surchargeTypeId],
		references: [surchargeTypes.id]
	}),
}));

export const disposalReasonsRelations = relations(disposalReasons, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [disposalReasons.createdBy],
		references: [users.id],
		relationName: "disposalReasons_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [disposalReasons.updatedBy],
		references: [users.id],
		relationName: "disposalReasons_updatedBy_users_id"
	}),
	disposals: many(disposals),
}));

export const disposalsRelations = relations(disposals, ({one, many}) => ({
	branch: one(branches, {
		fields: [disposals.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [disposals.cancelledBy],
		references: [users.id],
		relationName: "disposals_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [disposals.createdBy],
		references: [users.id],
		relationName: "disposals_createdBy_users_id"
	}),
	user_disposedBy: one(users, {
		fields: [disposals.disposedBy],
		references: [users.id],
		relationName: "disposals_disposedBy_users_id"
	}),
	disposalReason: one(disposalReasons, {
		fields: [disposals.reasonId],
		references: [disposalReasons.id]
	}),
	warehouse: one(warehouses, {
		fields: [disposals.warehouseId],
		references: [warehouses.id]
	}),
	disposalLines: many(disposalLines),
}));

export const internalIssueTypesRelations = relations(internalIssueTypes, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [internalIssueTypes.createdBy],
		references: [users.id],
		relationName: "internalIssueTypes_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [internalIssueTypes.updatedBy],
		references: [users.id],
		relationName: "internalIssueTypes_updatedBy_users_id"
	}),
	internalIssues: many(internalIssues),
}));

export const internalIssuesRelations = relations(internalIssues, ({one, many}) => ({
	branch: one(branches, {
		fields: [internalIssues.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [internalIssues.cancelledBy],
		references: [users.id],
		relationName: "internalIssues_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [internalIssues.createdBy],
		references: [users.id],
		relationName: "internalIssues_createdBy_users_id"
	}),
	internalIssueType: one(internalIssueTypes, {
		fields: [internalIssues.issueTypeId],
		references: [internalIssueTypes.id]
	}),
	user_issuedBy: one(users, {
		fields: [internalIssues.issuedBy],
		references: [users.id],
		relationName: "internalIssues_issuedBy_users_id"
	}),
	user_receiverUserId: one(users, {
		fields: [internalIssues.receiverUserId],
		references: [users.id],
		relationName: "internalIssues_receiverUserId_users_id"
	}),
	warehouse: one(warehouses, {
		fields: [internalIssues.warehouseId],
		references: [warehouses.id]
	}),
	internalIssueLines: many(internalIssueLines),
}));

export const transfersRelations = relations(transfers, ({one, many}) => ({
	branch_branchId: one(branches, {
		fields: [transfers.branchId],
		references: [branches.id],
		relationName: "transfers_branchId_branches_id"
	}),
	user_cancelledBy: one(users, {
		fields: [transfers.cancelledBy],
		references: [users.id],
		relationName: "transfers_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [transfers.createdBy],
		references: [users.id],
		relationName: "transfers_createdBy_users_id"
	}),
	warehouse_fromWarehouseId: one(warehouses, {
		fields: [transfers.fromWarehouseId],
		references: [warehouses.id],
		relationName: "transfers_fromWarehouseId_warehouses_id"
	}),
	user_receivedBy: one(users, {
		fields: [transfers.receivedBy],
		references: [users.id],
		relationName: "transfers_receivedBy_users_id"
	}),
	user_sentBy: one(users, {
		fields: [transfers.sentBy],
		references: [users.id],
		relationName: "transfers_sentBy_users_id"
	}),
	branch_toBranchId: one(branches, {
		fields: [transfers.toBranchId],
		references: [branches.id],
		relationName: "transfers_toBranchId_branches_id"
	}),
	warehouse_toWarehouseId: one(warehouses, {
		fields: [transfers.toWarehouseId],
		references: [warehouses.id],
		relationName: "transfers_toWarehouseId_warehouses_id"
	}),
	transferDiscrepancies: many(transferDiscrepancies),
	transferLines: many(transferLines),
}));

export const disposalLinesRelations = relations(disposalLines, ({one}) => ({
	product_baseProductId: one(products, {
		fields: [disposalLines.baseProductId],
		references: [products.id],
		relationName: "disposalLines_baseProductId_products_id"
	}),
	disposal: one(disposals, {
		fields: [disposalLines.disposalId],
		references: [disposals.id]
	}),
	productLot: one(productLots, {
		fields: [disposalLines.lotId],
		references: [productLots.id]
	}),
	product_productId: one(products, {
		fields: [disposalLines.productId],
		references: [products.id],
		relationName: "disposalLines_productId_products_id"
	}),
}));

export const internalIssueLinesRelations = relations(internalIssueLines, ({one}) => ({
	product_baseProductId: one(products, {
		fields: [internalIssueLines.baseProductId],
		references: [products.id],
		relationName: "internalIssueLines_baseProductId_products_id"
	}),
	internalIssue: one(internalIssues, {
		fields: [internalIssueLines.internalIssueId],
		references: [internalIssues.id]
	}),
	productLot: one(productLots, {
		fields: [internalIssueLines.lotId],
		references: [productLots.id]
	}),
	product_productId: one(products, {
		fields: [internalIssueLines.productId],
		references: [products.id],
		relationName: "internalIssueLines_productId_products_id"
	}),
}));

export const transferDiscrepanciesRelations = relations(transferDiscrepancies, ({one}) => ({
	user_reportedBy: one(users, {
		fields: [transferDiscrepancies.reportedBy],
		references: [users.id],
		relationName: "transferDiscrepancies_reportedBy_users_id"
	}),
	user_resolvedBy: one(users, {
		fields: [transferDiscrepancies.resolvedBy],
		references: [users.id],
		relationName: "transferDiscrepancies_resolvedBy_users_id"
	}),
	transfer: one(transfers, {
		fields: [transferDiscrepancies.transferId],
		references: [transfers.id]
	}),
}));

export const negativeStockAlertsRelations = relations(negativeStockAlerts, ({one}) => ({
	branch: one(branches, {
		fields: [negativeStockAlerts.branchId],
		references: [branches.id]
	}),
	user_cashierId: one(users, {
		fields: [negativeStockAlerts.cashierId],
		references: [users.id],
		relationName: "negativeStockAlerts_cashierId_users_id"
	}),
	device: one(devices, {
		fields: [negativeStockAlerts.deviceId],
		references: [devices.id]
	}),
	invoice: one(invoices, {
		fields: [negativeStockAlerts.invoiceId],
		references: [invoices.id]
	}),
	invoiceLine: one(invoiceLines, {
		fields: [negativeStockAlerts.invoiceLineId],
		references: [invoiceLines.id]
	}),
	product: one(products, {
		fields: [negativeStockAlerts.productId],
		references: [products.id]
	}),
	user_resolvedBy: one(users, {
		fields: [negativeStockAlerts.resolvedBy],
		references: [users.id],
		relationName: "negativeStockAlerts_resolvedBy_users_id"
	}),
	warehouse: one(warehouses, {
		fields: [negativeStockAlerts.warehouseId],
		references: [warehouses.id]
	}),
}));

export const syncSessionsRelations = relations(syncSessions, ({one}) => ({
	branch: one(branches, {
		fields: [syncSessions.branchId],
		references: [branches.id]
	}),
	device: one(devices, {
		fields: [syncSessions.deviceId],
		references: [devices.id]
	}),
}));

export const offlineInvoiceIssuesRelations = relations(offlineInvoiceIssues, ({one}) => ({
	branch: one(branches, {
		fields: [offlineInvoiceIssues.branchId],
		references: [branches.id]
	}),
	device: one(devices, {
		fields: [offlineInvoiceIssues.deviceId],
		references: [devices.id]
	}),
	invoice: one(invoices, {
		fields: [offlineInvoiceIssues.invoiceId],
		references: [invoices.id]
	}),
	user: one(users, {
		fields: [offlineInvoiceIssues.resolvedBy],
		references: [users.id]
	}),
}));

export const transferLinesRelations = relations(transferLines, ({one}) => ({
	product_baseProductId: one(products, {
		fields: [transferLines.baseProductId],
		references: [products.id],
		relationName: "transferLines_baseProductId_products_id"
	}),
	productLot: one(productLots, {
		fields: [transferLines.lotId],
		references: [productLots.id]
	}),
	product_productId: one(products, {
		fields: [transferLines.productId],
		references: [products.id],
		relationName: "transferLines_productId_products_id"
	}),
	transfer: one(transfers, {
		fields: [transferLines.transferId],
		references: [transfers.id]
	}),
}));

export const lotBalancesRelations = relations(lotBalances, ({one}) => ({
	productLot: one(productLots, {
		fields: [lotBalances.lotId],
		references: [productLots.id]
	}),
	product: one(products, {
		fields: [lotBalances.productId],
		references: [products.id]
	}),
	warehouse: one(warehouses, {
		fields: [lotBalances.warehouseId],
		references: [warehouses.id]
	}),
}));

export const debtAllocationsRelations = relations(debtAllocations, ({one}) => ({
	branch: one(branches, {
		fields: [debtAllocations.branchId],
		references: [branches.id]
	}),
}));

export const stockMovementsRelations = relations(stockMovements, ({one, many}) => ({
	branch: one(branches, {
		fields: [stockMovements.branchId],
		references: [branches.id]
	}),
	productLot: one(productLots, {
		fields: [stockMovements.lotId],
		references: [productLots.id]
	}),
	product: one(products, {
		fields: [stockMovements.productId],
		references: [products.id]
	}),
	stockMovement_reversesMovementId: one(stockMovements, {
		fields: [stockMovements.reversesMovementId],
		references: [stockMovements.id],
		relationName: "stockMovements_reversesMovementId_stockMovements_id"
	}),
	stockMovements_reversesMovementId: many(stockMovements, {
		relationName: "stockMovements_reversesMovementId_stockMovements_id"
	}),
	productSerial: one(productSerials, {
		fields: [stockMovements.serialId],
		references: [productSerials.id]
	}),
	stockMovement_sourceMovementId: one(stockMovements, {
		fields: [stockMovements.sourceMovementId],
		references: [stockMovements.id],
		relationName: "stockMovements_sourceMovementId_stockMovements_id"
	}),
	stockMovements_sourceMovementId: many(stockMovements, {
		relationName: "stockMovements_sourceMovementId_stockMovements_id"
	}),
	warehouse: one(warehouses, {
		fields: [stockMovements.warehouseId],
		references: [warehouses.id]
	}),
}));

export const partnerLedgerRelations = relations(partnerLedger, ({one, many}) => ({
	branch: one(branches, {
		fields: [partnerLedger.branchId],
		references: [branches.id]
	}),
	partnerLedger: one(partnerLedger, {
		fields: [partnerLedger.reversesEntryId],
		references: [partnerLedger.id],
		relationName: "partnerLedger_reversesEntryId_partnerLedger_id"
	}),
	partnerLedgers: many(partnerLedger, {
		relationName: "partnerLedger_reversesEntryId_partnerLedger_id"
	}),
}));

export const customerStatsRelations = relations(customerStats, ({one}) => ({
	branch: one(branches, {
		fields: [customerStats.branchId],
		references: [branches.id]
	}),
	customer: one(customers, {
		fields: [customerStats.customerId],
		references: [customers.id]
	}),
}));

export const supplierStatsRelations = relations(supplierStats, ({one}) => ({
	branch: one(branches, {
		fields: [supplierStats.branchId],
		references: [branches.id]
	}),
	supplier: one(suppliers, {
		fields: [supplierStats.supplierId],
		references: [suppliers.id]
	}),
}));

export const cashVouchersRelations = relations(cashVouchers, ({one, many}) => ({
	branch: one(branches, {
		fields: [cashVouchers.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [cashVouchers.cancelledBy],
		references: [users.id],
		relationName: "cashVouchers_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [cashVouchers.createdBy],
		references: [users.id],
		relationName: "cashVouchers_createdBy_users_id"
	}),
	cashFund: one(cashFunds, {
		fields: [cashVouchers.fundId],
		references: [cashFunds.id]
	}),
	cashVoucher_linkedVoucherId: one(cashVouchers, {
		fields: [cashVouchers.linkedVoucherId],
		references: [cashVouchers.id],
		relationName: "cashVouchers_linkedVoucherId_cashVouchers_id"
	}),
	cashVouchers_linkedVoucherId: many(cashVouchers, {
		relationName: "cashVouchers_linkedVoucherId_cashVouchers_id"
	}),
	cashVoucher_reversesVoucherId: one(cashVouchers, {
		fields: [cashVouchers.reversesVoucherId],
		references: [cashVouchers.id],
		relationName: "cashVouchers_reversesVoucherId_cashVouchers_id"
	}),
	cashVouchers_reversesVoucherId: many(cashVouchers, {
		relationName: "cashVouchers_reversesVoucherId_cashVouchers_id"
	}),
	shift: one(shifts, {
		fields: [cashVouchers.shiftId],
		references: [shifts.id]
	}),
	cashVoucherType: one(cashVoucherTypes, {
		fields: [cashVouchers.voucherTypeId],
		references: [cashVoucherTypes.id]
	}),
}));

export const costRecalcQueueRelations = relations(costRecalcQueue, ({one}) => ({
	branch: one(branches, {
		fields: [costRecalcQueue.branchId],
		references: [branches.id]
	}),
	product: one(products, {
		fields: [costRecalcQueue.productId],
		references: [products.id]
	}),
}));

export const processedClientEventsRelations = relations(processedClientEvents, ({one}) => ({
	user: one(users, {
		fields: [processedClientEvents.actorId],
		references: [users.id]
	}),
	device: one(devices, {
		fields: [processedClientEvents.deviceId],
		references: [devices.id]
	}),
}));

export const pointLedgerRelations = relations(pointLedger, ({one, many}) => ({
	branch: one(branches, {
		fields: [pointLedger.branchId],
		references: [branches.id]
	}),
	customer: one(customers, {
		fields: [pointLedger.customerId],
		references: [customers.id]
	}),
	pointLedger: one(pointLedger, {
		fields: [pointLedger.reversesEntryId],
		references: [pointLedger.id],
		relationName: "pointLedger_reversesEntryId_pointLedger_id"
	}),
	pointLedgers: many(pointLedger, {
		relationName: "pointLedger_reversesEntryId_pointLedger_id"
	}),
}));

export const postedDocMetricsRelations = relations(postedDocMetrics, ({one, many}) => ({
	branch: one(branches, {
		fields: [postedDocMetrics.branchId],
		references: [branches.id]
	}),
	product: one(products, {
		fields: [postedDocMetrics.productId],
		references: [products.id]
	}),
	postedDocMetric: one(postedDocMetrics, {
		fields: [postedDocMetrics.reversesId],
		references: [postedDocMetrics.id],
		relationName: "postedDocMetrics_reversesId_postedDocMetrics_id"
	}),
	postedDocMetrics: many(postedDocMetrics, {
		relationName: "postedDocMetrics_reversesId_postedDocMetrics_id"
	}),
}));

export const customerSaleEntriesRelations = relations(customerSaleEntries, ({one, many}) => ({
	branch: one(branches, {
		fields: [customerSaleEntries.branchId],
		references: [branches.id]
	}),
	customer: one(customers, {
		fields: [customerSaleEntries.customerId],
		references: [customers.id]
	}),
	customerSaleEntry: one(customerSaleEntries, {
		fields: [customerSaleEntries.reversesEntryId],
		references: [customerSaleEntries.id],
		relationName: "customerSaleEntries_reversesEntryId_customerSaleEntries_id"
	}),
	customerSaleEntries: many(customerSaleEntries, {
		relationName: "customerSaleEntries_reversesEntryId_customerSaleEntries_id"
	}),
}));

export const lineReturnEntriesRelations = relations(lineReturnEntries, ({one, many}) => ({
	lineReturnEntry: one(lineReturnEntries, {
		fields: [lineReturnEntries.reversesEntryId],
		references: [lineReturnEntries.id],
		relationName: "lineReturnEntries_reversesEntryId_lineReturnEntries_id"
	}),
	lineReturnEntries: many(lineReturnEntries, {
		relationName: "lineReturnEntries_reversesEntryId_lineReturnEntries_id"
	}),
}));

export const invariantRunsRelations = relations(invariantRuns, ({one}) => ({
	user: one(users, {
		fields: [invariantRuns.startedBy],
		references: [users.id]
	}),
}));

export const voucherCampaignsRelations = relations(voucherCampaigns, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [voucherCampaigns.createdBy],
		references: [users.id],
		relationName: "voucherCampaigns_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [voucherCampaigns.updatedBy],
		references: [users.id],
		relationName: "voucherCampaigns_updatedBy_users_id"
	}),
	vouchers: many(vouchers),
}));

export const docLineSerialsRelations = relations(docLineSerials, ({one}) => ({
	warehouse_fromWarehouseId: one(warehouses, {
		fields: [docLineSerials.fromWarehouseId],
		references: [warehouses.id],
		relationName: "docLineSerials_fromWarehouseId_warehouses_id"
	}),
	product: one(products, {
		fields: [docLineSerials.productId],
		references: [products.id]
	}),
	warehouse_toWarehouseId: one(warehouses, {
		fields: [docLineSerials.toWarehouseId],
		references: [warehouses.id],
		relationName: "docLineSerials_toWarehouseId_warehouses_id"
	}),
}));

export const orderLinesRelations = relations(orderLines, ({one}) => ({
	order: one(orders, {
		fields: [orderLines.orderId],
		references: [orders.id]
	}),
	product: one(products, {
		fields: [orderLines.productId],
		references: [products.id]
	}),
	promotion: one(promotions, {
		fields: [orderLines.promotionId],
		references: [promotions.id]
	}),
}));

export const taxProfilesRelations = relations(taxProfiles, ({one}) => ({
	branch: one(branches, {
		fields: [taxProfiles.branchId],
		references: [branches.id]
	}),
	user: one(users, {
		fields: [taxProfiles.updatedBy],
		references: [users.id]
	}),
}));

export const taxCategoryGroupsRelations = relations(taxCategoryGroups, ({one}) => ({
	category: one(categories, {
		fields: [taxCategoryGroups.categoryId],
		references: [categories.id]
	}),
	user: one(users, {
		fields: [taxCategoryGroups.updatedBy],
		references: [users.id]
	}),
}));

export const taxDeclarationsRelations = relations(taxDeclarations, ({one}) => ({
	branch: one(branches, {
		fields: [taxDeclarations.branchId],
		references: [branches.id]
	}),
	user_createdBy: one(users, {
		fields: [taxDeclarations.createdBy],
		references: [users.id],
		relationName: "taxDeclarations_createdBy_users_id"
	}),
	user_submittedBy: one(users, {
		fields: [taxDeclarations.submittedBy],
		references: [users.id],
		relationName: "taxDeclarations_submittedBy_users_id"
	}),
}));

export const einvoiceAccountsRelations = relations(einvoiceAccounts, ({one, many}) => ({
	user_createdBy: one(users, {
		fields: [einvoiceAccounts.createdBy],
		references: [users.id],
		relationName: "einvoiceAccounts_createdBy_users_id"
	}),
	user_updatedBy: one(users, {
		fields: [einvoiceAccounts.updatedBy],
		references: [users.id],
		relationName: "einvoiceAccounts_updatedBy_users_id"
	}),
	einvoiceDocuments: many(einvoiceDocuments),
}));

export const einvoiceDocumentsRelations = relations(einvoiceDocuments, ({one}) => ({
	einvoiceAccount: one(einvoiceAccounts, {
		fields: [einvoiceDocuments.accountId],
		references: [einvoiceAccounts.id]
	}),
	branch: one(branches, {
		fields: [einvoiceDocuments.branchId],
		references: [branches.id]
	}),
	invoice: one(invoices, {
		fields: [einvoiceDocuments.invoiceId],
		references: [invoices.id]
	}),
	user: one(users, {
		fields: [einvoiceDocuments.requestedBy],
		references: [users.id]
	}),
}));

export const commissionTableItemsRelations = relations(commissionTableItems, ({one}) => ({
	category: one(categories, {
		fields: [commissionTableItems.categoryId],
		references: [categories.id]
	}),
	product: one(products, {
		fields: [commissionTableItems.productId],
		references: [products.id]
	}),
	commissionTable: one(commissionTables, {
		fields: [commissionTableItems.tableId],
		references: [commissionTables.id]
	}),
}));

export const commissionTablesRelations = relations(commissionTables, ({many}) => ({
	commissionTableItems: many(commissionTableItems),
	employees: many(employees),
}));

export const employeesRelations = relations(employees, ({one, many}) => ({
	commissionTable: one(commissionTables, {
		fields: [employees.commissionTableId],
		references: [commissionTables.id]
	}),
	user_createdBy: one(users, {
		fields: [employees.createdBy],
		references: [users.id],
		relationName: "employees_createdBy_users_id"
	}),
	branch: one(branches, {
		fields: [employees.payBranchId],
		references: [branches.id]
	}),
	user_userId: one(users, {
		fields: [employees.userId],
		references: [users.id],
		relationName: "employees_userId_users_id"
	}),
	workSchedules: many(workSchedules),
	attendances: many(attendances),
	payslips: many(payslips),
	employeeBranches: many(employeeBranches),
}));

export const workShiftsRelations = relations(workShifts, ({one, many}) => ({
	branch: one(branches, {
		fields: [workShifts.branchId],
		references: [branches.id]
	}),
	workSchedules: many(workSchedules),
	attendances: many(attendances),
}));

export const workSchedulesRelations = relations(workSchedules, ({one}) => ({
	branch: one(branches, {
		fields: [workSchedules.branchId],
		references: [branches.id]
	}),
	user: one(users, {
		fields: [workSchedules.createdBy],
		references: [users.id]
	}),
	employee: one(employees, {
		fields: [workSchedules.employeeId],
		references: [employees.id]
	}),
	workShift: one(workShifts, {
		fields: [workSchedules.shiftId],
		references: [workShifts.id]
	}),
}));

export const attendancesRelations = relations(attendances, ({one}) => ({
	branch: one(branches, {
		fields: [attendances.branchId],
		references: [branches.id]
	}),
	employee: one(employees, {
		fields: [attendances.employeeId],
		references: [employees.id]
	}),
	workShift: one(workShifts, {
		fields: [attendances.shiftId],
		references: [workShifts.id]
	}),
	user: one(users, {
		fields: [attendances.updatedBy],
		references: [users.id]
	}),
}));

export const paysheetsRelations = relations(paysheets, ({one, many}) => ({
	branch: one(branches, {
		fields: [paysheets.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [paysheets.cancelledBy],
		references: [users.id],
		relationName: "paysheets_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [paysheets.createdBy],
		references: [users.id],
		relationName: "paysheets_createdBy_users_id"
	}),
	user_lockedBy: one(users, {
		fields: [paysheets.lockedBy],
		references: [users.id],
		relationName: "paysheets_lockedBy_users_id"
	}),
	payslips: many(payslips),
}));

export const payslipsRelations = relations(payslips, ({one}) => ({
	employee: one(employees, {
		fields: [payslips.employeeId],
		references: [employees.id]
	}),
	paysheet: one(paysheets, {
		fields: [payslips.paysheetId],
		references: [paysheets.id]
	}),
}));

export const fundBranchTransfersRelations = relations(fundBranchTransfers, ({one}) => ({
	user_cancelledBy: one(users, {
		fields: [fundBranchTransfers.cancelledBy],
		references: [users.id],
		relationName: "fundBranchTransfers_cancelledBy_users_id"
	}),
	branch_fromBranchId: one(branches, {
		fields: [fundBranchTransfers.fromBranchId],
		references: [branches.id],
		relationName: "fundBranchTransfers_fromBranchId_branches_id"
	}),
	cashFund_fromFundId: one(cashFunds, {
		fields: [fundBranchTransfers.fromFundId],
		references: [cashFunds.id],
		relationName: "fundBranchTransfers_fromFundId_cashFunds_id"
	}),
	user_receivedBy: one(users, {
		fields: [fundBranchTransfers.receivedBy],
		references: [users.id],
		relationName: "fundBranchTransfers_receivedBy_users_id"
	}),
	cashDoc: one(cashDocs, {
		fields: [fundBranchTransfers.sendDocId],
		references: [cashDocs.id]
	}),
	user_sentBy: one(users, {
		fields: [fundBranchTransfers.sentBy],
		references: [users.id],
		relationName: "fundBranchTransfers_sentBy_users_id"
	}),
	branch_toBranchId: one(branches, {
		fields: [fundBranchTransfers.toBranchId],
		references: [branches.id],
		relationName: "fundBranchTransfers_toBranchId_branches_id"
	}),
	cashFund_toFundId: one(cashFunds, {
		fields: [fundBranchTransfers.toFundId],
		references: [cashFunds.id],
		relationName: "fundBranchTransfers_toFundId_cashFunds_id"
	}),
}));

export const userProductGroupScopesRelations = relations(userProductGroupScopes, ({one}) => ({
	category: one(categories, {
		fields: [userProductGroupScopes.categoryId],
		references: [categories.id]
	}),
	user: one(users, {
		fields: [userProductGroupScopes.userId],
		references: [users.id]
	}),
}));

export const purchaseCostTypeBranchesRelations = relations(purchaseCostTypeBranches, ({one}) => ({
	branch: one(branches, {
		fields: [purchaseCostTypeBranches.branchId],
		references: [branches.id]
	}),
	purchaseCostType: one(purchaseCostTypes, {
		fields: [purchaseCostTypeBranches.costTypeId],
		references: [purchaseCostTypes.id]
	}),
}));

export const employeeBranchesRelations = relations(employeeBranches, ({one}) => ({
	branch: one(branches, {
		fields: [employeeBranches.branchId],
		references: [branches.id]
	}),
	employee: one(employees, {
		fields: [employeeBranches.employeeId],
		references: [employees.id]
	}),
}));

export const userCustomerStaffScopesRelations = relations(userCustomerStaffScopes, ({one}) => ({
	user_targetUserId: one(users, {
		fields: [userCustomerStaffScopes.targetUserId],
		references: [users.id],
		relationName: "userCustomerStaffScopes_targetUserId_users_id"
	}),
	user_userId: one(users, {
		fields: [userCustomerStaffScopes.userId],
		references: [users.id],
		relationName: "userCustomerStaffScopes_userId_users_id"
	}),
}));

export const rolePermissionsRelations = relations(rolePermissions, ({one}) => ({
	role: one(roles, {
		fields: [rolePermissions.roleId],
		references: [roles.id]
	}),
}));

export const productShelvesRelations = relations(productShelves, ({one}) => ({
	branch: one(branches, {
		fields: [productShelves.branchId],
		references: [branches.id]
	}),
	product: one(products, {
		fields: [productShelves.productId],
		references: [products.id]
	}),
	shelf: one(shelves, {
		fields: [productShelves.shelfId],
		references: [shelves.id]
	}),
}));

export const cashFundBranchesRelations = relations(cashFundBranches, ({one}) => ({
	branch: one(branches, {
		fields: [cashFundBranches.branchId],
		references: [branches.id]
	}),
	cashFund: one(cashFunds, {
		fields: [cashFundBranches.fundId],
		references: [cashFunds.id]
	}),
}));

export const shiftCashCountsRelations = relations(shiftCashCounts, ({one}) => ({
	shift: one(shifts, {
		fields: [shiftCashCounts.shiftId],
		references: [shifts.id]
	}),
}));

export const cashFundUsersRelations = relations(cashFundUsers, ({one}) => ({
	cashFund: one(cashFunds, {
		fields: [cashFundUsers.fundId],
		references: [cashFunds.id]
	}),
	user: one(users, {
		fields: [cashFundUsers.userId],
		references: [users.id]
	}),
}));

export const userBranchRolesRelations = relations(userBranchRoles, ({one}) => ({
	branch: one(branches, {
		fields: [userBranchRoles.branchId],
		references: [branches.id]
	}),
	role: one(roles, {
		fields: [userBranchRoles.roleId],
		references: [roles.id]
	}),
	user: one(users, {
		fields: [userBranchRoles.userId],
		references: [users.id]
	}),
}));

export const productBranchStatusRelations = relations(productBranchStatus, ({one}) => ({
	branch: one(branches, {
		fields: [productBranchStatus.branchId],
		references: [branches.id]
	}),
	product: one(products, {
		fields: [productBranchStatus.productId],
		references: [products.id]
	}),
}));

export const priceBookItemsRelations = relations(priceBookItems, ({one}) => ({
	priceBook: one(priceBooks, {
		fields: [priceBookItems.priceBookId],
		references: [priceBooks.id]
	}),
	product: one(products, {
		fields: [priceBookItems.productId],
		references: [products.id]
	}),
}));

export const userDevicePrefsRelations = relations(userDevicePrefs, ({one}) => ({
	device: one(devices, {
		fields: [userDevicePrefs.deviceId],
		references: [devices.id]
	}),
	priceBook: one(priceBooks, {
		fields: [userDevicePrefs.lastPriceBookId],
		references: [priceBooks.id]
	}),
	user: one(users, {
		fields: [userDevicePrefs.userId],
		references: [users.id]
	}),
}));

export const shiftTotalsRelations = relations(shiftTotals, ({one}) => ({
	shift: one(shifts, {
		fields: [shiftTotals.shiftId],
		references: [shifts.id]
	}),
}));

export const deviceSyncCursorsRelations = relations(deviceSyncCursors, ({one}) => ({
	device: one(devices, {
		fields: [deviceSyncCursors.deviceId],
		references: [devices.id]
	}),
}));

export const userPermissionOverridesRelations = relations(userPermissionOverrides, ({one}) => ({
	branch: one(branches, {
		fields: [userPermissionOverrides.branchId],
		references: [branches.id]
	}),
	user: one(users, {
		fields: [userPermissionOverrides.userId],
		references: [users.id]
	}),
}));

export const fundDailyRelations = relations(fundDaily, ({one}) => ({
	branch: one(branches, {
		fields: [fundDaily.branchId],
		references: [branches.id]
	}),
	cashFund: one(cashFunds, {
		fields: [fundDaily.fundId],
		references: [cashFunds.id]
	}),
}));

export const dailyBranchMetricsRelations = relations(dailyBranchMetrics, ({one}) => ({
	branch: one(branches, {
		fields: [dailyBranchMetrics.branchId],
		references: [branches.id]
	}),
}));

export const customerGroupMembersRelations = relations(customerGroupMembers, ({one}) => ({
	customer: one(customers, {
		fields: [customerGroupMembers.customerId],
		references: [customers.id]
	}),
	customerGroup: one(customerGroups, {
		fields: [customerGroupMembers.groupId],
		references: [customerGroups.id]
	}),
}));

export const stockBalancesRelations = relations(stockBalances, ({one}) => ({
	branch: one(branches, {
		fields: [stockBalances.branchId],
		references: [branches.id]
	}),
	product: one(products, {
		fields: [stockBalances.productId],
		references: [products.id]
	}),
	warehouse: one(warehouses, {
		fields: [stockBalances.warehouseId],
		references: [warehouses.id]
	}),
}));

export const branchCostsRelations = relations(branchCosts, ({one}) => ({
	branch: one(branches, {
		fields: [branchCosts.branchId],
		references: [branches.id]
	}),
	product: one(products, {
		fields: [branchCosts.productId],
		references: [products.id]
	}),
}));

export const openDebtItemsRelations = relations(openDebtItems, ({one}) => ({
	branch: one(branches, {
		fields: [openDebtItems.branchId],
		references: [branches.id]
	}),
}));

export const postedDocumentsRelations = relations(postedDocuments, ({one}) => ({
	branch: one(branches, {
		fields: [postedDocuments.branchId],
		references: [branches.id]
	}),
	user_cancelledBy: one(users, {
		fields: [postedDocuments.cancelledBy],
		references: [users.id],
		relationName: "postedDocuments_cancelledBy_users_id"
	}),
	user_createdBy: one(users, {
		fields: [postedDocuments.createdBy],
		references: [users.id],
		relationName: "postedDocuments_createdBy_users_id"
	}),
}));

export const dailyProductStatsRelations = relations(dailyProductStats, ({one}) => ({
	branch: one(branches, {
		fields: [dailyProductStats.branchId],
		references: [branches.id]
	}),
	product: one(products, {
		fields: [dailyProductStats.productId],
		references: [products.id]
	}),
}));