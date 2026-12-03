/** Đăng nhập / làm mới / đăng xuất / 2FA (01 A1; 02-api-gd1 §1.1). */
import { createHash, randomBytes } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { DB_POOL, type DbPool, withTx } from '../../../db.provider'
import { AuditService } from '../audit/audit.service'
import { newId } from '../common/ids'
import { PermissionService } from '../permissions/permission.service'
import { type AccessWindow, isWithinAccessWindows } from './access-window'
import type { AuthContext } from './context'
import { signJwt } from './jwt'
import { hashPassword, verifyPassword } from './password'
import { jwtSecret, open, seal } from './secrets'
import { newTotpSecret, otpauthUrl, verifyTotp } from './totp'

export const ACCESS_TTL_SEC = 15 * 60
/** S21: sai mật khẩu / mã 2FA LOCK_FAILS lần trong LOCK_MINUTES phút (kể từ lần đăng nhập đúng gần nhất) → tạm khóa tài khoản. */
export const LOCK_FAILS = 5
export const LOCK_MINUTES = 15
export const REFRESH_TTL_DAYS = 30

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
const newRefresh = () => randomBytes(32).toString('base64url')

export interface BranchOfUser {
  id: string
  code: string
  name: string
  status: string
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

/** two_factor_secret: "pending:<sealed>" khi đang cài, "<sealed>" khi đã bật. */
const PENDING = 'pending:'

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
  ) {}

  /**
   * Tạm khóa khi đoán mật khẩu (S21): đếm LOGIN_FAILED (sai mật khẩu / mã 2FA) của tên đăng nhập trong LOCK_MINUTES phút,
   * chỉ tính sau lần đăng nhập đúng / được đặt lại (LOGIN_RESET — infra/scripts/dat-lai-dang-nhap.sh) gần nhất. Đủ LOCK_FAILS → LOGIN_LOCKED tới khi lần sai thứ LOCK_FAILS (tính từ mới nhất) quá hạn.
   * Lúc đang khóa KHÔNG ghi thêm lần sai → không kéo dài khóa mãi. Dựa trên nhật ký sẵn có (index ở migration 0008).
   */
  private async checkLock(username: string): Promise<void> {
    const r = await this.pool.query<{ at: Date }>(
      `SELECT f.at FROM audit_logs f
       WHERE f.action = 'LOGIN_FAILED' AND lower(f.entity_code) = lower($1)
         AND f.after->>'reason' IN ('WRONG_PASSWORD', 'WRONG_OTP')
         AND f.at > now() - make_interval(mins => $2)
         AND f.at > coalesce((SELECT max(o.at) FROM audit_logs o
                              WHERE o.action IN ('LOGIN', 'LOGIN_RESET') AND lower(o.entity_code) = lower($1)), '-infinity')
       ORDER BY f.at DESC OFFSET $3 - 1 LIMIT 1`,
      [username, LOCK_MINUTES, LOCK_FAILS],
    )
    const nth = r.rows[0]?.at
    if (!nth) return
    // số phút còn khóa, làm tròn lên (số nguyên nhỏ — dùng phép chia nguyên)
    const ms = nth.getTime() + LOCK_MINUTES * 60_000 - Date.now()
    const mins = Math.max(1, ((ms + 59_999) / 60_000) | 0)
    throw new DomainError(
      'LOGIN_LOCKED',
      `Đăng nhập sai quá ${LOCK_FAILS} lần — tạm khóa, thử lại sau ${mins} phút`,
      {
        retryAfterMinutes: mins,
      },
    )
  }

  async branchesOf(userId: string, isOwner: boolean): Promise<BranchOfUser[]> {
    const r = await this.pool.query(
      `SELECT b.id, b.code, b.name, b.status, ubr.role_id, r.name AS role_name
       FROM branches b LEFT JOIN user_branch_roles ubr ON ubr.branch_id = b.id AND ubr.user_id = $1
       LEFT JOIN roles r ON r.id = ubr.role_id
       WHERE $2::bool OR ubr.user_id IS NOT NULL ORDER BY b.code`,
      [userId, isOwner],
    )
    return r.rows.map((x) => ({
      id: x.id,
      code: x.code,
      name: x.name,
      status: x.status,
      roleId: x.role_id,
      roleName: x.role_name,
    }))
  }

  async login(
    input: { username: string; password: string; deviceCode?: string; otp?: string },
    meta: { ip?: string; userAgent?: string },
  ): Promise<LoginResult> {
    const u = (
      await this.pool.query(
        `SELECT id, username, password_hash, display_name, status, is_owner, two_factor_secret,
           (SELECT json_agg(json_build_object('weekday', w.weekday, 'start', w.start_time::text, 'end', w.end_time::text))
              FROM user_access_windows w WHERE w.user_id = users.id) AS windows
         FROM users WHERE lower(username) = lower($1) AND deleted_at IS NULL`,
        [input.username],
      )
    ).rows[0]
    await this.checkLock(input.username)
    const fail = async (reason: string, userId: string | null = null) => {
      await this.audit.write(
        this.pool,
        { userId, ip: meta.ip },
        {
          module: 'platform',
          action: 'LOGIN_FAILED',
          entityType: 'user',
          entityId: userId,
          entityCode: input.username,
          after: { reason },
        },
      )
    }
    if (!u || !(await verifyPassword(u.password_hash, input.password))) {
      await fail('WRONG_PASSWORD', u?.id ?? null)
      throw new DomainError('UNAUTHENTICATED', 'Sai tên đăng nhập hoặc mật khẩu')
    }
    if (u.status !== 'ACTIVE') {
      await fail('INACTIVE', u.id)
      throw new DomainError('UNAUTHENTICATED', 'Tài khoản đã ngừng hoạt động')
    }
    if (!u.is_owner && !isWithinAccessWindows((u.windows as AccessWindow[] | null) ?? [], new Date())) {
      await fail('ACCESS_TIME', u.id)
      throw new DomainError('ACCESS_TIME_DENIED', 'Ngoài khung giờ được phép truy cập')
    }
    const secret: string | null = u.two_factor_secret
    if (secret && !secret.startsWith(PENDING)) {
      if (!input.otp) throw new DomainError('TWO_FACTOR_REQUIRED', 'Nhập mã xác thực 2 lớp')
      if (!verifyTotp(open(secret), input.otp, Date.now())) {
        await fail('WRONG_OTP', u.id)
        throw new DomainError('UNAUTHENTICATED', 'Mã xác thực 2 lớp không đúng')
      }
    }
    let device: LoginResult['device'] = null
    if (input.deviceCode) {
      const d = (
        await this.pool.query(`SELECT id, code, branch_id, name, status FROM devices WHERE code = $1`, [
          input.deviceCode,
        ])
      ).rows[0]
      if (!d || d.status !== 'ACTIVE')
        throw new DomainError('UNAUTHENTICATED', 'Máy bán không hợp lệ hoặc đã bị thu hồi')
      const acc = await this.perms.branchAccess(this.pool, u.id, d.branch_id, u.is_owner)
      if (!acc.member)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không làm việc ở chi nhánh của máy bán này')
      device = { id: d.id, code: d.code, branchId: d.branch_id, name: d.name }
    }
    const refresh = newRefresh()
    const sid = newId()
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `INSERT INTO sessions(id, user_id, device_id, refresh_token_hash, ip, user_agent, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7))`,
        [
          sid,
          u.id,
          device?.id ?? null,
          sha256(refresh),
          meta.ip ?? null,
          meta.userAgent ?? null,
          REFRESH_TTL_DAYS,
        ],
      )
      if (device) await tx.query(`UPDATE devices SET last_seen_at = now() WHERE id = $1`, [device.id])
      await this.audit.write(
        tx,
        { userId: u.id, deviceId: device?.id, ip: meta.ip },
        {
          module: 'platform',
          action: 'LOGIN',
          entityType: 'user',
          entityId: u.id,
          entityCode: u.username,
          branchId: device?.branchId ?? null,
        },
      )
    })
    return {
      accessToken: this.access(u.id, sid, device?.id),
      refreshToken: refresh,
      expiresIn: ACCESS_TTL_SEC,
      user: {
        id: u.id,
        username: u.username,
        displayName: u.display_name,
        isOwner: u.is_owner,
        twoFactorEnabled: !!secret && !secret.startsWith(PENDING),
      },
      branches: await this.branchesOf(u.id, u.is_owner),
      device,
    }
  }

  private access(userId: string, sid: string, deviceId?: string): string {
    const now = Math.trunc(Date.now() / 1000)
    return signJwt({ sub: userId, sid, did: deviceId, iat: now, exp: now + ACCESS_TTL_SEC }, jwtSecret())
  }

  /** Đổi token: xoay vòng refresh token (token cũ hết dùng được). */
  async refresh(
    refreshToken: string,
  ): Promise<{ accessToken: string; refreshToken: string; expiresIn: number }> {
    const next = newRefresh()
    const r = await this.pool.query<{ id: string; user_id: string; device_id: string | null }>(
      `UPDATE sessions s SET refresh_token_hash = $2
       FROM users u WHERE s.refresh_token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
         AND u.id = s.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
       RETURNING s.id, s.user_id, s.device_id`,
      [sha256(refreshToken), sha256(next)],
    )
    const s = r.rows[0]
    if (!s) throw new DomainError('UNAUTHENTICATED', 'Phiên đăng nhập đã kết thúc, vui lòng đăng nhập lại')
    return {
      accessToken: this.access(s.user_id, s.id, s.device_id ?? undefined),
      refreshToken: next,
      expiresIn: ACCESS_TTL_SEC,
    }
  }

  async logout(a: AuthContext): Promise<void> {
    await withTx(this.pool, async (tx) => {
      await tx.query(`UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [
        a.sessionId,
      ])
      await this.audit.write(tx, a, {
        module: 'platform',
        action: 'LOGOUT',
        entityType: 'user',
        entityId: a.userId,
      })
    })
  }

  async setup2fa(a: AuthContext): Promise<{ secret: string; otpauthUrl: string }> {
    const u = (
      await this.pool.query(`SELECT username, two_factor_secret FROM users WHERE id = $1`, [a.userId])
    ).rows[0]
    if (u.two_factor_secret && !String(u.two_factor_secret).startsWith(PENDING))
      throw new DomainError('VALIDATION_FAILED', 'Đã bật xác thực 2 lớp')
    const secret = newTotpSecret()
    await this.pool.query(`UPDATE users SET two_factor_secret = $2, updated_at = now() WHERE id = $1`, [
      a.userId,
      PENDING + seal(secret),
    ])
    return { secret, otpauthUrl: otpauthUrl(secret, u.username) }
  }

  async verify2fa(a: AuthContext, code: string): Promise<{ enabled: true }> {
    const u = (await this.pool.query(`SELECT two_factor_secret FROM users WHERE id = $1`, [a.userId])).rows[0]
    const s: string | null = u?.two_factor_secret
    if (!s || !s.startsWith(PENDING))
      throw new DomainError('VALIDATION_FAILED', 'Chưa bắt đầu cài xác thực 2 lớp')
    const sealed = s.slice(PENDING.length)
    if (!verifyTotp(open(sealed), code, Date.now()))
      throw new DomainError('VALIDATION_FAILED', 'Mã xác thực không đúng')
    await withTx(this.pool, async (tx) => {
      await tx.query(`UPDATE users SET two_factor_secret = $2, updated_at = now() WHERE id = $1`, [
        a.userId,
        sealed,
      ])
      await this.audit.write(tx, a, {
        module: 'platform',
        action: 'UPDATE',
        entityType: 'user',
        entityId: a.userId,
        after: { twoFactor: true },
      })
    })
    return { enabled: true }
  }

  /** Tự đổi mật khẩu: cần mật khẩu cũ; các phiên khác bị đăng xuất, phiên hiện tại giữ. */
  async changePassword(a: AuthContext, current: string, next: string): Promise<void> {
    const u = (await this.pool.query(`SELECT password_hash FROM users WHERE id = $1`, [a.userId])).rows[0]
    if (!u || !(await verifyPassword(u.password_hash, current)))
      throw new DomainError('VALIDATION_FAILED', 'Mật khẩu hiện tại không đúng')
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `UPDATE users SET password_hash = $2, updated_at = now(), updated_by = $1 WHERE id = $1`,
        [a.userId, await hashPassword(next)],
      )
      await tx.query(
        `UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
        [a.userId, a.sessionId],
      )
      await this.audit.write(tx, a, {
        module: 'platform',
        action: 'UPDATE',
        entityType: 'user',
        entityId: a.userId,
        after: { passwordChanged: true },
      })
    })
  }

  /** Đăng xuất mọi phiên của người dùng (đổi quyền, ngừng hoạt động, xóa). */
  static async revokeAll(db: { query: DbPool['query'] }, userId: string): Promise<number> {
    const r = await db.query(
      `UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    )
    return r.rowCount ?? 0
  }
}
