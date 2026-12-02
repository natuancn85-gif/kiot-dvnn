/**
 * Client HTTP dùng chung web + POS (hợp đồng mục 5). Mọi gọi API đi qua đây:
 * tự gắn Authorization, X-Branch-Id, X-Device-Id; lệnh chứng từ gắn Idempotency-Key;
 * token hết hạn → tự làm mới 1 lần rồi gọi lại; mất phiên → onAuthLost().
 */
import type { ErrorCode } from '@kiot/contracts'
import type { LoginResult, MeDto, TokenPair } from './dto'

export type ClientErrorCode = ErrorCode | 'NETWORK_ERROR'

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ClientErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export interface SessionStore {
  get(key: 'access' | 'refresh' | 'branch' | 'device'): string | null
  set(key: 'access' | 'refresh' | 'branch' | 'device', v: string | null): void
}

/** Lưu phiên trong localStorage (mỗi app một tiền tố). Môi trường không có localStorage → bộ nhớ tạm. */
export function browserStore(prefix: string): SessionStore {
  const mem = new Map<string, string>()
  const ls = typeof localStorage !== 'undefined' ? localStorage : undefined
  return {
    get: (k) => {
      try {
        return ls ? ls.getItem(`${prefix}.${k}`) : (mem.get(k) ?? null)
      } catch {
        return mem.get(k) ?? null
      }
    },
    set: (k, v) => {
      try {
        if (ls) {
          if (v === null) ls.removeItem(`${prefix}.${k}`)
          else ls.setItem(`${prefix}.${k}`, v)
        } else if (v === null) mem.delete(k)
        else mem.set(k, v)
      } catch {
        if (v === null) mem.delete(k)
        else mem.set(k, v)
      }
    },
  }
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | null | undefined>
  body?: unknown
  /** Lệnh chứng từ: = client_uuid. true → tự sinh. */
  idempotencyKey?: string | true
  /** false = không gửi X-Branch-Id; chuỗi = chi nhánh khác chi nhánh đang chọn. */
  branch?: string | false
  headers?: Record<string, string>
  signal?: AbortSignal
}

export interface ApiClientOptions {
  baseUrl?: string
  store?: SessionStore
  fetch?: typeof fetch
  onAuthLost?: (e: ApiError) => void
}

const uuid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (crypto.getRandomValues(new Uint8Array(1))[0]! & 15) >>> 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
      })

/** Thay {id} trong đường dẫn: path('/api/v1/platform/users/{id}', { id }). */
export function path(tpl: string, params: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_m, k: string) => {
    const v = params[k]
    if (v === undefined) throw new Error(`Thiếu tham số ${k} cho ${tpl}`)
    return encodeURIComponent(v)
  })
}

export class ApiClient {
  readonly store: SessionStore
  private readonly baseUrl: string
  private readonly f: typeof fetch
  private refreshing: Promise<boolean> | null = null

  constructor(private readonly opts: ApiClientOptions = {}) {
    this.baseUrl = opts.baseUrl ?? ''
    this.store = opts.store ?? browserStore('kiot')
    this.f = opts.fetch ?? ((...a) => fetch(...a))
  }

  get branchId(): string | null {
    return this.store.get('branch')
  }
  setBranch(id: string | null): void {
    this.store.set('branch', id)
  }
  get isLoggedIn(): boolean {
    return !!this.store.get('access')
  }

  async request<T>(method: string, url: string, o: RequestOptions = {}, retried = false): Promise<T> {
    const h: Record<string, string> = { accept: 'application/json', ...(o.headers ?? {}) }
    if (o.body !== undefined) h['content-type'] = 'application/json'
    const access = this.store.get('access')
    if (access) h.authorization = `Bearer ${access}`
    const branch = o.branch === false ? null : (o.branch ?? this.store.get('branch'))
    if (branch) h['x-branch-id'] = branch
    const device = this.store.get('device')
    if (device) h['x-device-id'] = device
    if (o.idempotencyKey) h['idempotency-key'] = o.idempotencyKey === true ? uuid() : o.idempotencyKey
    let full = this.baseUrl + url
    if (o.query) {
      const qs = new URLSearchParams()
      for (const [k, v] of Object.entries(o.query))
        if (v !== undefined && v !== null && v !== '') qs.set(k, String(v))
      const s = qs.toString()
      if (s) full += (full.includes('?') ? '&' : '?') + s
    }
    let res: Response
    try {
      res = await this.f(full, {
        method,
        headers: h,
        body: o.body === undefined ? undefined : JSON.stringify(o.body),
        signal: o.signal,
      })
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw e
      throw new ApiError(0, 'NETWORK_ERROR', 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.')
    }
    if (res.status === 204) return undefined as T
    const text = await res.text()
    let data: unknown = null
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = { message: text }
      }
    }
    if (res.ok) return data as T
    // Máy chủ API chưa chạy / đang khởi động lại: proxy (Vite, Caddy…) trả 500 rỗng hoặc 502/503/504
    // → coi như mất kết nối (POS chuyển sang bán offline, web báo rõ thay vì "Lỗi hệ thống").
    if ((res.status >= 502 && res.status <= 504) || (res.status >= 500 && !text))
      throw new ApiError(
        0,
        'NETWORK_ERROR',
        'Không kết nối được máy chủ API (máy chủ chưa chạy hoặc đang khởi động lại). Thử lại sau ít giây.',
      )
    const b = (data ?? {}) as { code?: ClientErrorCode; message?: string; details?: Record<string, unknown> }
    const err = new ApiError(
      res.status,
      b.code ?? 'INTERNAL_ERROR',
      b.message ?? `Lỗi ${res.status}`,
      b.details,
    )
    if (
      res.status === 401 &&
      !url.startsWith('/api/v1/auth/login') &&
      !url.startsWith('/api/v1/auth/refresh')
    ) {
      if (!retried && err.code === 'UNAUTHENTICATED' && (await this.tryRefresh()))
        return this.request<T>(method, url, o, true)
      this.clearSession()
      this.opts.onAuthLost?.(err)
    }
    throw err
  }

  private tryRefresh(): Promise<boolean> {
    const rt = this.store.get('refresh')
    if (!rt) return Promise.resolve(false)
    this.refreshing ??= this.request<TokenPair>('POST', '/api/v1/auth/refresh', {
      body: { refreshToken: rt },
      branch: false,
    })
      .then((t) => {
        this.store.set('access', t.accessToken)
        this.store.set('refresh', t.refreshToken)
        return true
      })
      .catch(() => false)
      .finally(() => {
        this.refreshing = null
      })
    return this.refreshing
  }

  get<T>(url: string, query?: RequestOptions['query'], o: Omit<RequestOptions, 'query' | 'body'> = {}) {
    return this.request<T>('GET', url, { ...o, query })
  }
  post<T>(url: string, body?: unknown, o: Omit<RequestOptions, 'body'> = {}) {
    return this.request<T>('POST', url, { ...o, body })
  }
  put<T>(url: string, body?: unknown, o: Omit<RequestOptions, 'body'> = {}) {
    return this.request<T>('PUT', url, { ...o, body })
  }
  del<T = void>(url: string, o: RequestOptions = {}) {
    return this.request<T>('DELETE', url, o)
  }
  /** Lệnh chứng từ (tạo / hoàn thành / hủy / sửa): luôn có Idempotency-Key. Gửi lại cùng key → kết quả cũ. */
  command<T>(url: string, body: unknown, key: string = uuid(), method: 'POST' | 'PUT' = 'POST') {
    return this.request<T>(method, url, { body, idempotencyKey: key })
  }

  /** Tải file (xlsx, pdf…) có xác thực → Blob. */
  async download(url: string, query?: RequestOptions['query']): Promise<Blob> {
    const h: Record<string, string> = {}
    const access = this.store.get('access')
    if (access) h.authorization = `Bearer ${access}`
    const branch = this.store.get('branch')
    if (branch) h['x-branch-id'] = branch
    let full = this.baseUrl + url
    if (query) {
      const qs = new URLSearchParams()
      for (const [k, v] of Object.entries(query))
        if (v !== undefined && v !== null && v !== '') qs.set(k, String(v))
      if (qs.toString()) full += '?' + qs.toString()
    }
    const r = await this.f(full, { headers: h })
    if (!r.ok) {
      const b = (await r.json().catch(() => ({}))) as { code?: ClientErrorCode; message?: string }
      throw new ApiError(r.status, b.code ?? 'INTERNAL_ERROR', b.message ?? `Lỗi ${r.status}`)
    }
    return r.blob()
  }

  /** Gửi file (multipart, trường "file"). */
  async upload<T>(url: string, file: Blob, filename: string, query?: RequestOptions['query']): Promise<T> {
    const fd = new FormData()
    fd.append('file', file, filename)
    const h: Record<string, string> = {}
    const access = this.store.get('access')
    if (access) h.authorization = `Bearer ${access}`
    const branch = this.store.get('branch')
    if (branch) h['x-branch-id'] = branch
    let full = this.baseUrl + url
    if (query) {
      const qs = new URLSearchParams()
      for (const [k, v] of Object.entries(query))
        if (v !== undefined && v !== null && v !== '') qs.set(k, String(v))
      if (qs.toString()) full += '?' + qs.toString()
    }
    const r = await this.f(full, { method: 'POST', headers: h, body: fd })
    const b = (await r.json().catch(() => ({}))) as T & {
      code?: ClientErrorCode
      message?: string
      details?: Record<string, unknown>
    }
    if (!r.ok)
      throw new ApiError(r.status, b.code ?? 'INTERNAL_ERROR', b.message ?? `Lỗi ${r.status}`, b.details)
    return b
  }

  // ───────────── Đăng nhập ─────────────
  async login(b: {
    username: string
    password: string
    deviceCode?: string
    otp?: string
  }): Promise<LoginResult> {
    const r = await this.request<LoginResult>('POST', '/api/v1/auth/login', { body: b, branch: false })
    this.store.set('access', r.accessToken)
    this.store.set('refresh', r.refreshToken)
    this.store.set('device', r.device?.id ?? null)
    const cur = this.store.get('branch')
    if (!cur || !r.branches.some((x) => x.id === cur))
      this.store.set('branch', r.branches.length === 1 ? r.branches[0]!.id : null)
    return r
  }
  /** Lưu phiên máy bán vừa nhận (KV01). */
  private savePos(r: LoginResult): LoginResult {
    this.store.set('access', r.accessToken)
    this.store.set('refresh', r.refreshToken)
    this.store.set('device', r.device?.id ?? null)
    if (r.device) this.store.set('branch', r.device.branchId)
    return r
  }
  /** Trang quản lý: xin vé 60 giây để mở màn hình bán hàng mà không đăng nhập lại (KV01). */
  handoff(): Promise<{ token: string; expiresIn: number }> {
    return this.post('/api/v1/auth/handoff', undefined, { branch: false })
  }
  /** Máy bán: đổi vé từ trang quản lý lấy phiên máy bán ở chi nhánh `branchId` (máy tự đăng ký, không cần mã máy). */
  async exchangeHandoff(b: {
    handoffToken: string
    installId: string
    branchId: string
    deviceName?: string
  }) {
    return this.savePos(
      await this.request<LoginResult>('POST', '/api/v1/auth/handoff/exchange', { body: b, branch: false }),
    )
  }
  /** Máy bán: vào / đổi chi nhánh tại chỗ — phiên mới gắn máy tự đăng ký ở chi nhánh `branchId`. */
  async posSession(b: { installId: string; branchId: string; deviceName?: string }) {
    return this.savePos(
      await this.request<LoginResult>('POST', '/api/v1/auth/pos-session', { body: b, branch: false }),
    )
  }
  me(): Promise<MeDto> {
    return this.get<MeDto>('/api/v1/auth/me')
  }
  async logout(): Promise<void> {
    try {
      if (this.isLoggedIn) await this.post('/api/v1/auth/logout', undefined, { branch: false })
    } finally {
      this.clearSession()
    }
  }
  clearSession(): void {
    this.store.set('access', null)
    this.store.set('refresh', null)
  }
  newKey(): string {
    return uuid()
  }
}
