/**
 * Giao diện công khai của module platform (S05). Module khác CHỈ import từ file này.
 */
export { PlatformModule } from './platform.module'
// Đăng nhập, quyền, phạm vi chi nhánh
export type { AuthContext } from './auth/context'
export {
  AllowInactiveBranch,
  ApiIdempotency,
  ApiIfMatch,
  BranchScope,
  CurrentAuth,
  IdempotencyKey,
  IfMatch,
  Public,
  RequirePermission,
  requireBranch,
} from './auth/decorators'
export { PermissionService, type BranchAccess } from './permissions/permission.service'
export {
  assertOwnBackDoc,
  assertOwnDoc,
  ownDocSql,
  seesOtherBackStaff,
  seesOtherStaff,
} from './permissions/other-staff'
// Thiết lập, nhật ký, thông báo, sự kiện
export { SettingsService, type SettingDto } from './settings/settings.service'
export { assertTxnTimeChangeable } from './settings/txn-time-lock'
export { AuditService, type AuditInput, type AuditAction, type AuditActor } from './audit/audit.service'
export { NotificationService, type NotificationRequest } from './notifications/notification.service'
export { EventBus, type DeliveredEvent, type EventHandler } from './notifications/event-bus'
export { OutboxRuntime } from './notifications/outbox-runtime'
// Chi nhánh / kho
export { BranchHooks, type BranchCreatedHook, type CreatedBranch } from './branches/branch-hooks'
export {
  BranchesService,
  type BranchDto,
  type WarehouseDto,
  type DeviceDto,
} from './branches/branches.service'
// Nhà cung cấp dịch vụ cho posting-engine + engine dùng chung
export {
  PlatformCancelPolicy,
  PlatformCodes,
  PlatformShiftProvider,
  formatDocCode,
  formatDeviceCode,
  MANAGER_CANCEL_DAYS,
  platformAuditSink,
  platformPeriodLock,
  sameBusinessDayRule,
  type CodeRule,
  type OwnDocRule,
} from './engine/providers'
export { POSTING_ENGINE } from './engine/engine.provider'
export { InvariantsService, type InvariantRunDto } from './cost/invariants.service'
// Tiện ích chung cho controller của module khác
export { newId, isUuid } from './common/ids'
export { textMatchSql } from './common/text-search'
export { checkDraftVersion, draftUpdatedAt, type DraftTable } from './common/draft-version'
export { decodeCursor, encodeCursor, pageLimit, toPage, type Page } from './common/pagination'
export {
  IsDecimalString,
  IsInList,
  IsUuidList,
  IsUuidStr,
  Trim,
  UuidPipe,
  idList,
  validationExceptionFactory,
} from './common/validation'
export { toErrorBody } from './common/error.filter'
export { open as openSecret, seal as sealSecret } from './auth/secrets'
export { assertXlsxSafe } from './common/xlsx-guard'
