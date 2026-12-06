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
import { signJwt, verifyJwt } from './jwt'
import { hashPassword, verifyPassword } from './password'
import { jwtSecret, open, seal } from './secrets'
import { newTotpSecret, otpauthUrl, verifyTotp } from './totp'

export const ACCESS_TTL_SEC = 15 * 60
/** S21: sai mật khẩu / mã 2FA LOCK_FAILS lần trong LOCK_MINUTES phút (kể từ lần đăng nhập đúng gần nhất) → tạm khóa tài khoản. */
export const LOCK_FAILS = 5
/** Rà bảo mật 04/12/2026: ngưỡng theo tên đăng nhập (mọi nơi) và theo địa chỉ IP (mọi tên). */
export const LOCK_FAILS_USER = 20
export const LOCK_FAILS_IP = 30
export const LOCK_MINUTES = 15
/** Nơi (IP) đã đăng nhập đúng trong số ngày này = "nơi quen" — không bị khóa theo ngưỡng "mọi nơi". */
export const KNOWN_IP_DAYS = 30

/** IP nội bộ / loopback / Docker (không phải địa chỉ Internet thật). */
export function isPrivateIp(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^::ffff:/, '')
  return (
    /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(v) ||
    v === '::1' ||
    /^f[cd][0-9a-f]{2}:/.test(v) ||
    v.startsWith('fe80:')
  )
}
export const REFRESH_TTL_DAYS = 30
/** Vé chuyển phiên trang quản lý → bán hàng sống 60 giây. */
export const HANDOFF_TTL_SEC = 60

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

/** Số lượt đăng nhập cùng giữ kết nối khóa (mỗi lượt cầm 1 kết nối + dùng thêm kết nối của pool để kiểm). */
const LOGIN_SLOTS = 3

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
  ) {}

  /**
   * Tạm khóa khi đoán mật khẩu (S21): đếm LOGIN_FAILED (sai mật khẩu / mã 2FA) trong LOCK_MINUTES phút, chỉ tính sau lần đăng
   * nhập đúng / được đặt lại (LOGIN_RESET — infra/scripts/dat-lai-dang-nhap.sh) gần nhất của tên đăng nhập. Lúc đang khóa KHÔNG ghi
   * thêm lần sai → không kéo dài khóa mãi. Dựa trên nhật ký sẵn có (index ở migration 0008, 0026).
   * Rà bảo mật 04/12/2026 — 3 ngưỡng:
   * - cùng tên đăng nhập + cùng địa chỉ IP: LOCK_FAILS lần (người ở nơi khác không bị khóa lây — chống cố tình khóa Chủ cửa hàng);
   * - cùng tên đăng nhập, mọi nơi: LOCK_FAILS_USER lần (dò mật khẩu từ nhiều địa chỉ);
   * - cùng địa chỉ IP, mọi tên: LOCK_FAILS_IP lần (dò mật khẩu nhiều tài khoản từ 1 nơi).
   * Không biết IP → khóa theo tên đăng nhập sau LOCK_FAILS lần như trước.
   */
  private async checkLock(username: string, ip?: string): Promise<void> {
    const sinceOk = `f.at > coalesce((SELECT max(o.at) FROM audit_logs o
                              WHERE o.action IN ('LOGIN', 'LOGIN_RESET') AND lower(o.entity_code) = lower(f.entity_code)), '-infinity')`
    const nth = async (where: string, params: unknown[], n: number): Promise<Date | undefined> => {
      const r = await this.pool.query<{ at: Date }>(
        `SELECT f.at FROM audit_logs f
         WHERE f.action = 'LOGIN_FAILED' AND f.after->>'reason' IN ('WRONG_PASSWORD', 'WRONG_OTP')
           AND f.at > now() - make_interval(mins => $1) AND ${sinceOk} AND ${where}
         ORDER BY f.at DESC OFFSET $2 - 1 LIMIT 1`,
        [LOCK_MINUTES, n, ...params],
      )
      return r.rows[0]?.at
    }
    let hits: (Date | undefined)[]
    if (!ip) hits = [await nth(`lower(f.entity_code) = lower($3)`, [username], LOCK_FAILS)]
    else {
      // Rà bảo mật vòng 2 (05/12/2026): nơi tài khoản đã đăng nhập đúng trong KNOWN_IP_DAYS ngày → không bị khóa theo "mọi nơi"
      // (người lạ cố gõ sai không khóa được Chủ cửa hàng ở cửa hàng); IP nội bộ / Docker (cả cửa hàng chung 1 địa chỉ) không khóa
      // theo "mọi tài khoản" (1 người gõ sai không khóa cả quầy).
      const known = !!(
        await this.pool.query(
          `SELECT 1 FROM audit_logs WHERE action = 'LOGIN' AND lower(entity_code) = lower($1) AND ip = $2
             AND at > now() - make_interval(days => $3) LIMIT 1`,
          [username, ip, KNOWN_IP_DAYS],
        )
      ).rowCount
      hits = [
        await nth(`lower(f.entity_code) = lower($3) AND f.ip = $4`, [username, ip], LOCK_FAILS),
        known ? undefined : await nth(`lower(f.entity_code) = lower($3)`, [username], LOCK_FAILS_USER),
        isPrivateIp(ip) ? undefined : await nth(`f.ip = $3`, [ip], LOCK_FAILS_IP),
      ]
    }
    const at = hits.filter((x): x is Date => !!x).sort((x, y) => y.getTime() - x.getTime())[0]
    if (!at) return
    // số phút còn khóa, làm tròn lên (số nguyên nhỏ — dùng phép chia nguyên)
    const ms = at.getTime() + LOCK_MINUTES * 60_000 - Date.now()
    const mins = Math.max(1, ((ms + 59_999) / 60_000) | 0)
    throw new DomainError(
      'LOGIN_LOCKED',
      `Đăng nhập sai quá nhiều lần — tạm khóa, thử lại sau ${mins} phút`,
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

  /** CR-058 (A-lock): mỗi tên đăng nhập xử lý 1 lần đăng nhập tại 1 thời điểm — đoán song song không vượt ngưỡng khóa. */
  private readonly loginQueue = new Map<string, Promise<unknown>>()

  async login(
    input: { username: string; password: string; deviceCode?: string; otp?: string },
    meta: { ip?: string; userAgent?: string },
  ): Promise<LoginResult> {
    const k = input.username.toLowerCase()
    const prev = this.loginQueue.get(k) ?? Promise.resolve()
    const run = prev.catch(() => undefined).then(() => this.loginLocked(k, input, meta))
    const tail = run.catch(() => undefined)
    this.loginQueue.set(k, tail)
    void tail.then(() => {
      if (this.loginQueue.get(k) === tail) this.loginQueue.delete(k)
    })
    return run
  }

  private loginRunning = 0
  private readonly loginWaiters: (() => void)[] = []
  private async loginSlot(): Promise<void> {
    if (this.loginRunning < LOGIN_SLOTS) {
      this.loginRunning++
      return
    }
    // Lượt được nhường thẳng từ `loginSlotFree` (không giảm rồi tăng lại bộ đếm).
    await new Promise<void>((r) => this.loginWaiters.push(r))
  }
  private loginSlotFree(): void {
    const next = this.loginWaiters.shift()
    if (next) next()
    else this.loginRunning--
  }

  /**
   * CR-059: chạy nhiều bản API thì hàng đợi trong 1 bản chưa đủ → thêm khóa tư vấn CSDL theo tên đăng nhập (giữ trên 1 kết nối
   * riêng trong lúc kiểm). Không lấy được khóa (bản API khác đang kiểm cùng tên) → trả kết nối, chờ rồi thử lại; hết lượt thì
   * báo thử lại — không giữ kết nối trong lúc chờ nên không làm cạn pool.
   */
  private async loginLocked(
    k: string,
    input: { username: string; password: string; deviceCode?: string; otp?: string },
    meta: { ip?: string; userAgent?: string },
  ): Promise<LoginResult> {
    for (let i = 0; i < 20; i++) {
      // Kết nối giữ khóa nằm ngoài các kết nối `loginOne` cần → chỉ cho LOGIN_SLOTS lượt giữ cùng lúc, số còn lại xếp hàng
      // trong bộ nhớ (không cầm kết nối). Nhiều người đăng nhập cùng lúc không còn làm cạn pool.
      await this.loginSlot()
      let got = false
      try {
        const c = await this.pool.connect()
        try {
          got = (
            await c.query<{ ok: boolean }>(`SELECT pg_try_advisory_lock(hashtext($1)) AS ok`, [`login:${k}`])
          ).rows[0]!.ok
          if (got) return await this.loginOne(input, meta)
        } finally {
          if (got) await c.query(`SELECT pg_advisory_unlock(hashtext($1))`, [`login:${k}`]).catch(() => {})
          c.release()
        }
      } finally {
        this.loginSlotFree()
      }
      await new Promise((r) => setTimeout(r, 150))
    }
    throw new DomainError(
      'UNAUTHENTICATED',
      'Tài khoản đang được đăng nhập ở nơi khác — thử lại sau vài giây',
    )
  }

  private async loginOne(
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
    await this.checkLock(input.username, meta.ip)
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

  /**
   * Vé chuyển phiên (KV01): đang đăng nhập trang quản lý → bấm "Bán hàng" → máy bán đổi vé lấy phiên riêng,
   * không phải gõ lại mật khẩu. Vé ký bằng cùng khóa JWT nhưng có `typ: 'handoff'` (AccessGuard từ chối dùng làm token).
   */
  handoff(a: AuthContext): { token: string; expiresIn: number } {
    const now = Math.trunc(Date.now() / 1000)
    return {
      token: signJwt(
        {
          sub: a.userId,
          sid: a.sessionId,
          typ: 'handoff',
          jti: newId(),
          iat: now,
          exp: now + HANDOFF_TTL_SEC,
        },
        jwtSecret(),
      ),
      expiresIn: HANDOFF_TTL_SEC,
    }
  }

  /**
   * Phiên máy bán không cần khai báo mã máy (KV01). Nguồn danh tính: vé chuyển phiên từ trang quản lý (`handoffToken`)
   * hoặc phiên máy bán hiện tại (`current` — vừa đăng nhập bằng mật khẩu, hoặc đổi chi nhánh tại chỗ).
   * Máy (devices) tìm theo `installId` do máy sinh; chưa có → tự tạo mã M… ; có rồi → chuyển sang chi nhánh được chọn.
   * Tạo phiên mới gắn máy; phiên máy bán cũ (nếu có) bị đóng. Mọi thao tác vẫn ghi theo tài khoản (user_id).
   */
  async posSession(
    input: { installId: string; branchId: string; handoffToken?: string; deviceName?: string },
    current: AuthContext | null,
    meta: { ip?: string; userAgent?: string },
  ): Promise<LoginResult> {
    let userId: string
    let revokeSid: string | null = null
    let via: 'HANDOFF' | 'POS'
    if (input.handoffToken) {
      const c = verifyJwt(input.handoffToken, jwtSecret(), Date.now() / 1000)
      if (!c || c.typ !== 'handoff')
        throw new DomainError('UNAUTHENTICATED', 'Vé vào bán hàng đã hết hạn — bấm lại nút "Bán hàng"')
      const s = (
        await this.pool.query(
          `SELECT user_id FROM sessions WHERE id = $1 AND revoked_at IS NULL AND expires_at > now()`,
          [c.sid],
        )
      ).rows[0]
      if (!s || s.user_id !== c.sub)
        throw new DomainError('UNAUTHENTICATED', 'Phiên đăng nhập đã kết thúc, vui lòng đăng nhập lại')
      // Vé chỉ dùng 1 lần (CR-045): ai lấy được đường dẫn #vao=… sau khi máy đã vào thì không dùng lại được.
      if (c.jti) {
        await this.pool.query(`DELETE FROM used_handoff_tickets WHERE used_at < now() - interval '1 day'`)
        const used = await this.pool.query(
          `INSERT INTO used_handoff_tickets(jti) VALUES ($1) ON CONFLICT (jti) DO NOTHING`,
          [c.jti],
        )
        if (!used.rowCount)
          throw new DomainError('UNAUTHENTICATED', 'Vé vào bán hàng đã được dùng — bấm lại nút "Bán hàng"')
      }
      userId = c.sub
      via = 'HANDOFF'
    } else if (current) {
      userId = current.userId
      revokeSid = current.sessionId
      via = 'POS'
    } else throw new DomainError('UNAUTHENTICATED', 'Cần đăng nhập')

    const u = (
      await this.pool.query(
        `SELECT id, username, display_name, status, is_owner, two_factor_secret, deleted_at,
           (SELECT json_agg(json_build_object('weekday', w.weekday, 'start', w.start_time::text, 'end', w.end_time::text))
              FROM user_access_windows w WHERE w.user_id = users.id) AS windows
         FROM users WHERE id = $1`,
        [userId],
      )
    ).rows[0]
    if (!u || u.status !== 'ACTIVE' || u.deleted_at)
      throw new DomainError('UNAUTHENTICATED', 'Tài khoản đã ngừng hoạt động')
    if (!u.is_owner && !isWithinAccessWindows((u.windows as AccessWindow[] | null) ?? [], new Date()))
      throw new DomainError('ACCESS_TIME_DENIED', 'Ngoài khung giờ được phép truy cập')
    const acc = await this.perms.branchAccess(this.pool, u.id, input.branchId, u.is_owner)
    if (!acc.exists || !acc.member)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không làm việc ở chi nhánh này', {
        branchId: input.branchId,
      })
    if (acc.status !== 'ACTIVE') throw new DomainError('BRANCH_INACTIVE', 'Chi nhánh đã ngừng hoạt động')

    const refresh = newRefresh()
    const sid = newId()
    const device = await withTx(this.pool, async (tx) => {
      // Khóa theo mã cài đặt: 2 tab mở cùng lúc không tạo 2 máy.
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext('pos-install:' || $1))`, [input.installId])
      let d = (
        await tx.query(`SELECT id, code, branch_id, name, status FROM devices WHERE install_id = $1`, [
          input.installId,
        ])
      ).rows[0]
      if (d && d.status !== 'ACTIVE')
        throw new DomainError('UNAUTHENTICATED', 'Máy bán này đã bị thu hồi — liên hệ quản lý')
      if (!d) {
        await tx.query(`SELECT pg_advisory_xact_lock(hashtext('pos-device-code'))`)
        const n = (
          await tx.query<{ n: number }>(
            `SELECT COALESCE(MAX(substring(code from 2)::int), 0) + 1 AS n FROM devices`,
          )
        ).rows[0]!.n
        if (n > 99999) throw new DomainError('VALIDATION_FAILED', 'Hết mã máy bán (M99999)')
        const name = (input.deviceName?.trim() || 'Máy bán tự đăng ký').slice(0, 100)
        d = {
          id: newId(),
          code: `M${String(n).padStart(3, '0')}`,
          branch_id: input.branchId,
          name,
          status: 'ACTIVE',
        }
        await tx.query(
          `INSERT INTO devices(id, code, branch_id, name, install_id, created_by, updated_by, last_seen_at)
           VALUES ($1,$2,$3,$4,$5,$6,$6, now())`,
          [d.id, d.code, d.branch_id, d.name, input.installId, u.id],
        )
        await this.audit.write(
          tx,
          { userId: u.id, ip: meta.ip },
          {
            module: 'platform',
            action: 'CREATE',
            entityType: 'device',
            entityId: d.id,
            entityCode: d.code,
            branchId: d.branch_id,
            after: { code: d.code, name: d.name, auto: true },
          },
        )
      } else {
        await tx.query(
          `UPDATE devices SET branch_id = $2, last_seen_at = now(), updated_at = now(), updated_by = $3 WHERE id = $1`,
          [d.id, input.branchId, u.id],
        )
        d.branch_id = input.branchId
      }
      if (revokeSid)
        await tx.query(
          `UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
          [revokeSid, u.id],
        )
      await tx.query(
        `INSERT INTO sessions(id, user_id, device_id, refresh_token_hash, ip, user_agent, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7))`,
        [sid, u.id, d.id, sha256(refresh), meta.ip ?? null, meta.userAgent ?? null, REFRESH_TTL_DAYS],
      )
      await this.audit.write(
        tx,
        { userId: u.id, deviceId: d.id, ip: meta.ip },
        {
          module: 'platform',
          action: 'LOGIN',
          entityType: 'user',
          entityId: u.id,
          entityCode: u.username,
          branchId: input.branchId,
          after: { via, device: d.code },
        },
      )
      return { id: d.id as string, code: d.code as string, branchId: input.branchId, name: d.name as string }
    })
    const secret: string | null = u.two_factor_secret
    return {
      accessToken: this.access(u.id, sid, device.id),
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
      `UPDATE sessions s SET refresh_token_hash = $2, last_used_at = now()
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
