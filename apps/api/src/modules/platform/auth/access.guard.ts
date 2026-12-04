/**
 * Guard toàn cục: đăng nhập (token + phiên còn hiệu lực + khung giờ) → phạm vi chi nhánh (X-Branch-Id)
 * → quyền (@RequirePermission). Mặc định MỌI route cần đăng nhập, trừ @Public().
 */
import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { DomainError } from '@kiot/contracts'
import { DB_POOL, type DbPool } from '../../../db.provider'
import { isUuid } from '../common/ids'
import { PermissionService } from '../permissions/permission.service'
import { type AccessWindow, isWithinAccessWindows } from './access-window'
import { type ApiRequest, clientIp, header } from './context'
import {
  ALLOW_INACTIVE_BRANCH_KEY,
  ALLOW_WITHOUT_2FA_KEY,
  BRANCH_SCOPE_KEY,
  PERMISSIONS_KEY,
  PUBLIC_KEY,
  owner2faRequired,
} from './decorators'
import { verifyJwt } from './jwt'
import { jwtSecret } from './secrets'

interface SessionRow {
  user_id: string
  device_id: string | null
  revoked_at: Date | null
  expires_at: Date
  status: string
  is_owner: boolean
  deleted_at: Date | null
  device_status: string | null
  windows: AccessWindow[] | null
  tfa: boolean
}

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly perms: PermissionService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true
    const targets = [ctx.getHandler(), ctx.getClass()]
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true
    const req = ctx.switchToHttp().getRequest<ApiRequest>()

    const authz = header(req, 'authorization')
    const token = authz?.startsWith('Bearer ') ? authz.slice(7) : undefined
    const claims = token ? verifyJwt(token, jwtSecret(), Date.now() / 1000) : null
    if (!claims || claims.typ)
      throw new DomainError('UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn')

    const s = (
      await this.pool.query<SessionRow>(
        `SELECT s.user_id, s.device_id, s.revoked_at, s.expires_at, u.status, u.is_owner, u.deleted_at,
           d.status AS device_status,
           (u.two_factor_secret IS NOT NULL AND u.two_factor_secret NOT LIKE 'pending:%') AS tfa,
           (SELECT json_agg(json_build_object('weekday', w.weekday, 'start', w.start_time::text, 'end', w.end_time::text))
              FROM user_access_windows w WHERE w.user_id = u.id) AS windows
         FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN devices d ON d.id = s.device_id
         WHERE s.id = $1`,
        [claims.sid],
      )
    ).rows[0]
    if (!s || s.user_id !== claims.sub || s.revoked_at || s.expires_at <= new Date())
      throw new DomainError('UNAUTHENTICATED', 'Phiên đăng nhập đã kết thúc, vui lòng đăng nhập lại')
    if (s.status !== 'ACTIVE' || s.deleted_at)
      throw new DomainError('UNAUTHENTICATED', 'Tài khoản đã ngừng hoạt động')
    if (s.device_status && s.device_status !== 'ACTIVE')
      throw new DomainError('UNAUTHENTICATED', 'Máy bán đã bị thu hồi')
    if (!s.is_owner && !isWithinAccessWindows(s.windows ?? [], new Date()))
      throw new DomainError('ACCESS_TIME_DENIED', 'Ngoài khung giờ được phép truy cập')
    if (
      s.is_owner &&
      !s.tfa &&
      owner2faRequired() &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_2FA_KEY, targets)
    )
      throw new DomainError(
        'TWO_FACTOR_SETUP_REQUIRED',
        'Chủ cửa hàng cần bật xác thực 2 lớp trước khi dùng — vào Tài khoản › Xác thực 2 lớp',
      )

    const needBranch = this.reflector.getAllAndOverride<boolean>(BRANCH_SCOPE_KEY, targets) ?? false
    const needPerms = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, targets) ?? []
    const branchId = header(req, 'x-branch-id')
    let permissions: ReadonlySet<string> = new Set()
    if (branchId !== undefined || needBranch) {
      if (!branchId) throw new DomainError('VALIDATION_FAILED', 'Thiếu header X-Branch-Id')
      if (!isUuid(branchId)) throw new DomainError('VALIDATION_FAILED', 'X-Branch-Id không hợp lệ')
      const acc = await this.perms.branchAccess(this.pool, s.user_id, branchId, s.is_owner)
      if (!acc.exists || !acc.member)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không làm việc ở chi nhánh này', { branchId })
      if (
        acc.status === 'INACTIVE' &&
        req.method !== 'GET' &&
        !this.reflector.getAllAndOverride<boolean>(ALLOW_INACTIVE_BRANCH_KEY, targets)
      )
        throw new DomainError('BRANCH_INACTIVE', 'Chi nhánh đã ngừng hoạt động', { branchId })
      permissions = acc.permissions
      const missing = needPerms.filter((k) => !permissions.has(k))
      if (missing.length)
        throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền thực hiện thao tác này', { missing })
    }
    req.auth = {
      userId: s.user_id,
      sessionId: claims.sid,
      deviceId: s.device_id ?? undefined,
      isOwner: s.is_owner,
      branchId,
      permissions,
      ip: clientIp(req),
    }
    return true
  }
}
