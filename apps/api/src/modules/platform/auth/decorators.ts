import { SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common'
import { ApiBearerAuth, ApiHeader } from '@nestjs/swagger'
import { DomainError, type PermissionKey } from '@kiot/contracts'
import type { ApiRequest, AuthContext } from './context'

export const PUBLIC_KEY = 'kiot:public'
export const PERMISSIONS_KEY = 'kiot:permissions'
export const BRANCH_SCOPE_KEY = 'kiot:branch-scope'
export const ALLOW_INACTIVE_BRANCH_KEY = 'kiot:allow-inactive-branch'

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
