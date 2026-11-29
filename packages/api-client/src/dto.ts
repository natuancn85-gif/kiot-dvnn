/**
 * Kiểu dữ liệu TRẢ VỀ của API. Phần gửi lên (body, query) sinh tự động trong generated/schema.ts;
 * phần trả về khai tay ở đây cho tới khi API khai @ApiOkResponse (nợ kỹ thuật ghi ở bàn giao S06).
 * Tiền / SL / giá luôn là chuỗi.
 */
export interface Page<T> {
  items: T[]
  nextCursor: string | null
}

export interface BranchOfUser {
  id: string
  code: string
  name: string
  status: 'ACTIVE' | 'INACTIVE'
  roleId: string | null
  roleName: string | null
}
export interface LoginResult {
  accessToken: string
  refreshToken: string
  expiresIn: number
  user: { id: string; username: string; displayName: string; isOwner: boolean; twoFactorEnabled: boolean }
  branches: BranchOfUser[]
  device: { id: string; code: string; branchId: string; name: string } | null
}
export interface TokenPair {
  accessToken: string
  refreshToken: string
  expiresIn: number
}
export interface MeDto {
  user: {
    id: string
    username: string
    displayName: string
    phone: string | null
    email: string | null
    isOwner: boolean
    twoFactorEnabled: boolean
  }
  branches: BranchOfUser[]
  branchId: string | null
  deviceId: string | null
  permissions: string[]
}

export interface BranchRoleDto {
  branchId: string
  branchName: string
  roleId: string
  roleName: string
  overrides: { key: string; granted: boolean }[]
}
export interface UserDto {
  id: string
  username: string
  displayName: string
  phone: string | null
  email: string | null
  status: 'ACTIVE' | 'INACTIVE'
  isOwner: boolean
  twoFactorEnabled: boolean
  branchRoles: BranchRoleDto[]
}
export interface UserDetailDto extends UserDto {
  accessWindows: { weekday: number; startTime: string; endTime: string }[]
  productGroupIds: string[]
}
export interface RoleDto {
  id: string
  name: string
  isSystem: boolean
  permissions: string[]
  userCount: number
}
export interface PermissionGroup {
  group: string
  label: string
  permissions: { key: string; label: string; ownerOnly: boolean }[]
}
export interface BranchDto {
  id: string
  code: string
  name: string
  phone: string | null
  address: string | null
  area: string | null
  ward: string | null
  pickupAddress: string | null
  status: 'ACTIVE' | 'INACTIVE'
  lockDate: string | null
}
export interface WarehouseDto {
  id: string
  branchId: string
  code: string
  name: string
  allowsDirectSale: boolean
  isDefault: boolean
  status: 'ACTIVE' | 'INACTIVE'
}
export interface DeviceDto {
  id: string
  code: string
  branchId: string
  name: string
  status: 'ACTIVE' | 'REVOKED'
  lastSeenAt: string | null
  lastClockOffsetMs: string | null
  lastDeviceSeq: string
}
export interface SettingDto {
  key: string
  scope: 'SYSTEM' | 'BRANCH'
  branchId: string | null
  value: unknown
  isDefault: boolean
}
export interface AuditLogDto {
  id: string
  at: string
  userId: string | null
  branchId: string | null
  deviceId: string | null
  ip: string | null
  module: string
  action: string
  entityType: string
  entityId: string | null
  entityCode: string | null
  before: unknown
  after: unknown
}
export interface NotificationDto {
  id: string
  template: string
  data: Record<string, unknown>
  branchId: string | null
  createdAt: string
  readAt: string | null
}
export interface PrintTemplateDto {
  id: string
  docType: string
  name: string
  paperSize: string
  html: string
  isDefault: boolean
  branchId: string | null
}
