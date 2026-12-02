/**
 * Đẩy dữ liệu vào app qua API thật (đúng quyền, đúng bộ ghi sổ — không ghi thẳng CSDL):
 * hàng hóa / khách / NCC bằng chính chức năng "Nhập file Excel" của app; tồn đầu = phiếu kiểm kho ĐẦU KỲ (giá vốn nhập tay);
 * nợ đầu = phiếu điều chỉnh công nợ (DCN). Khóa Idempotency sinh từ nội dung → chạy lại không nhân đôi.
 */
import { createHash } from 'node:crypto'
import type { ChiNhanhApp } from './chuyen-doi'

/* eslint-disable @typescript-eslint/no-explicit-any -- JSON trả về từ API */
type J = any

/** UUID dạng v8 sinh cố định từ chuỗi — dùng làm Idempotency-Key (chạy lại cùng nội dung → app trả kết quả cũ). */
export function khoaCoDinh(...parts: string[]): string {
  const h = createHash('sha256').update(parts.join('\u0001')).digest('hex')
  const v = (Number.parseInt(h[16]!, 16) & 0x3) | 0x8
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${v.toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

export class LoiApp extends Error {
  constructor(
    readonly status: number,
    readonly body: J,
    what: string,
  ) {
    super(`${what}: ${body?.message ?? `HTTP ${status}`}`)
  }
}

export class App {
  private token = ''
  constructor(
    private readonly base: string,
    private readonly log: (s: string) => void = () => {},
  ) {}

  async call(
    method: string,
    path: string,
    c: { branch?: string; body?: unknown; key?: string; form?: FormData; what?: string } = {},
  ): Promise<J> {
    const h: Record<string, string> = {}
    if (!c.form) h['content-type'] = 'application/json'
    if (this.token) h.authorization = `Bearer ${this.token}`
    if (c.branch) h['x-branch-id'] = c.branch
    if (c.key) h['idempotency-key'] = c.key
    let r: Response
    try {
      r = await fetch(this.base + '/api/v1' + path, {
        method,
        headers: h,
        body: c.form ?? (c.body === undefined ? undefined : JSON.stringify(c.body)),
      })
    } catch {
      throw new Error(`Không kết nối được app ở ${this.base} — app đã bật chưa?`)
    }
    const t = await r.text()
    let body: J = null
    try {
      body = t ? JSON.parse(t) : null
    } catch {
      body = t
    }
    if (r.status >= 300) throw new LoiApp(r.status, body, c.what ?? `${method} ${path}`)
    return body
  }

  async dangNhap(user: string, pass: string) {
    const r = await this.call('POST', '/auth/login', {
      body: { username: user, password: pass },
      what: 'Đăng nhập app',
    })
    if (!r.accessToken) throw new Error('Đăng nhập app cần mã 2FA — dùng tài khoản chưa bật 2FA hoặc tắt tạm')
    this.token = r.accessToken
    const me = await this.call('GET', '/auth/me')
    if (!me.user?.isOwner) throw new Error('Cần tài khoản Chủ cửa hàng để chuyển dữ liệu')
    return me
  }

  async chiNhanh(): Promise<ChiNhanhApp[]> {
    const me = await this.call('GET', '/auth/me')
    return (me.branches as J[])
      .filter((b) => b.status === 'ACTIVE')
      .map((b) => ({ id: b.id, code: b.code, name: b.name }))
  }

  async taoChiNhanh(code: string, name: string, phone: string, address: string): Promise<ChiNhanhApp> {
    const first = (await this.chiNhanh())[0]
    const r = await this.call('POST', '/platform/branches', {
      branch: first?.id,
      body: {
        code,
        name: name.slice(0, 200),
        phone: phone.slice(0, 20) || undefined,
        address: address.slice(0, 500) || undefined,
      },
      what: `Tạo chi nhánh ${name}`,
    })
    return { id: r.id, code: r.code ?? code, name: r.name ?? name }
  }

  async khoMacDinh(branchId: string): Promise<string> {
    const r = await this.call('GET', '/platform/warehouses', { branch: branchId })
    const w = (r.items as J[]).find((x) => x.branchId === branchId && x.isDefault)
    if (!w) throw new Error(`Chi nhánh ${branchId} chưa có kho mặc định`)
    return w.id
  }

  async nhapFile(path: string, branch: string, file: Buffer, ten: string) {
    const form = new FormData()
    form.append(
      'file',
      new Blob([new Uint8Array(file)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      ten,
    )
    return this.call('POST', path, { branch, form, what: `Nhập ${ten}` })
  }

  /** Mọi trang của một danh sách có `nextCursor`. */
  async tatCa(path: string, branch: string, q: Record<string, string> = {}): Promise<J[]> {
    const out: J[] = []
    let cursor: string | undefined
    do {
      const u = new URLSearchParams({ ...q, limit: '500', ...(cursor ? { cursor } : {}) })
      const r = await this.call('GET', `${path}?${u}`, { branch })
      out.push(...(r.items as J[]))
      cursor = r.nextCursor ?? undefined
    } while (cursor)
    return out
  }
}
