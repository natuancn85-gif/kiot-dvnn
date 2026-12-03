import { SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common'
import { ApiBearerAuth, ApiHeader } from '@nestjs/swagger'
import { DomainError, type PermissionKey } from '@kiot/contracts'
import type { ApiRequest, AuthContext } from './context'

export const PUBLIC_KEY = 'kiot:public'
export const PERMISSIONS_KEY = 'kiot:permissions'
export const BRANCH_SCOPE_KEY = 'kiot:branch-scope'
export const ALLOW_INACTIVE_BRANCH_KEY = 'kiot:allow-inactive-branch'
export const ALLOW_WITHOUT_2FA_KEY = 'kiot:allow-without-2fa'

/**
 * S21: route dùng được khi Chủ cửa hàng CHƯA bật 2FA mà máy chủ bắt buộc (OWNER_2FA_REQUIRED=1) —
 * xem tài khoản, cài 2FA, đổi mật khẩu, đăng xuất. Mọi route khác trả TWO_FACTOR_SETUP_REQUIRED.
 */
export const AllowWithout2fa = () => SetMetadata(ALLOW_WITHOUT_2FA_KEY, true)

/** Máy chủ có bắt Chủ cửa hàng bật 2FA không (production đặt OWNER_2FA_REQUIRED=1 — infra/compose.yml). */
export const owner2faRequired = () => process.env.OWNER_2FA_REQUIRED === '1'

/** Không cần đăng nhập (đăng nhập, làm mới token, giờ máy chủ, health). */
export const Public = () => SetMetadata(PUBLIC_KEY, true)

/**
 * Cần TẤT CẢ quyền liệt kê ở chi nhánh đang làm việc (X-Branch-Id bắt buộc).
 * Chủ cửa hàng có mọi quyền ở mọi chi nhánh.
 */
export const RequirePermission =
  (...keys: PermissionKey[]) =>
  (target: object, key?: string | symbol, desc?: PropertyDescriptor) => {
    SetMetadata(PERMISSIONS_KEY, keys)(target, key!, desc!)
    SetMetadata(BRANCH_SCOPE_KEY, true)(target, key!, desc!)
    ApiHeader({ name: 'X-Branch-Id', required: true, description: 'Chi nhánh đang làm việc' })(
      target,
      key!,
      desc!,
    )
  }

/** API theo chi nhánh nhưng không cần quyền riêng: vẫn bắt X-Branch-Id + kiểm thuộc chi nhánh. */
export const BranchScope = () => (target: object, key?: string | symbol, desc?: PropertyDescriptor) => {
  SetMetadata(BRANCH_SCOPE_KEY, true)(target, key!, desc!)
  ApiHeader({ name: 'X-Branch-Id', required: true, description: 'Chi nhánh đang làm việc' })(
    target,
    key!,
    desc!,
  )
}

/** Cho phép ghi ở chi nhánh Ngừng hoạt động (vd. nhận chuyển hàng đang dở — 01 A2). */
export const AllowInactiveBranch = () => SetMetadata(ALLOW_INACTIVE_BRANCH_KEY, true)

/** Lấy AuthContext của request (đã đăng nhập). */
export const CurrentAuth = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthContext => {
  const req = ctx.switchToHttp().getRequest<ApiRequest>()
  if (!req.auth) throw new DomainError('UNAUTHENTICATED', 'Chưa đăng nhập')
  return req.auth
})

/** Lấy chi nhánh đang làm việc (bắt buộc có). */
export function requireBranch(a: AuthContext): string {
  if (!a.branchId) throw new DomainError('VALIDATION_FAILED', 'Thiếu header X-Branch-Id')
  return a.branchId
}

export const ApiAuth = () => ApiBearerAuth()

/** Header Idempotency-Key (= client_uuid) — bắt buộc với lệnh tạo / hủy / sửa chứng từ (hợp đồng mục 5). */
export const IdempotencyKey = createParamDecorator((_d: unknown, ctx: ExecutionContext): string => {
  const req = ctx.switchToHttp().getRequest<ApiRequest>()
  const raw = req.headers['idempotency-key']
  const v = Array.isArray(raw) ? raw[0] : raw
  if (!v || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v))
    throw new DomainError('VALIDATION_FAILED', 'Thiếu hoặc sai header Idempotency-Key (UUID)')
  return v.toLowerCase()
})

/** Khai header Idempotency-Key trong OpenAPI. */
export const ApiIdempotency = () =>
  ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'client_uuid — gửi lại cùng key → kết quả cũ',
  })

/**
 * Header If-Match khi sửa phiếu tạm (02-api §chứng từ, S21): giá trị = `updatedAt` của phiếu lúc mở (GET chi tiết / PUT trước trả về).
 * Phiếu đã được lưu sau đó → 409 VERSION_CONFLICT. Không gửi → không kiểm (ghi đè như trước). Chấp nhận dạng có ngoặc kép kiểu ETag.
 */
export const IfMatch = createParamDecorator((_d: unknown, ctx: ExecutionContext): string | null => {
  const req = ctx.switchToHttp().getRequest<ApiRequest>()
  const raw = req.headers['if-match']
  const v = (Array.isArray(raw) ? raw[0] : raw)
    ?.trim()
    .replace(/^W\//, '')
    .replace(/^"(.*)"$/, '$1')
  if (!v || v === '*') return null
  if (Number.isNaN(Date.parse(v)))
    throw new DomainError('VALIDATION_FAILED', 'Header If-Match phải là updatedAt của phiếu')
  return v
})

/** Khai header If-Match trong OpenAPI. */
export const ApiIfMatch = () =>
  ApiHeader({
    name: 'If-Match',
    required: false,
    description: 'updatedAt của phiếu lúc mở — người khác vừa lưu phiếu → 409 VERSION_CONFLICT',
  })
