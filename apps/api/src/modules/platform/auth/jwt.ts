/** Token truy cập: JWT HS256 tối giản (node:crypto) — chỉ ký/kiểm alg cố định, so chữ ký thời gian hằng. */
import { createHmac, timingSafeEqual } from 'node:crypto'

const HEADER = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')

export interface AccessClaims {
  sub: string
  sid: string
  did?: string
  /** 'handoff' = vé chuyển phiên sang máy bán (60 giây), KHÔNG dùng làm token truy cập. */
  typ?: 'handoff'
  /** Mã vé chuyển phiên (CR-045) — mỗi vé dùng 1 lần. */
  jti?: string
  iat: number
  exp: number
}

const sig = (data: string, secret: string) => createHmac('sha256', secret).update(data).digest('base64url')

export function signJwt(claims: AccessClaims, secret: string): string {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return `${HEADER}.${body}.${sig(`${HEADER}.${body}`, secret)}`
}

export function verifyJwt(token: string, secret: string, nowSec: number): AccessClaims | null {
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== HEADER) return null
  const expect = Buffer.from(sig(`${parts[0]}.${parts[1]}`, secret))
  const got = Buffer.from(parts[2]!)
  if (expect.length !== got.length || !timingSafeEqual(expect, got)) return null
  try {
    const c = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as AccessClaims
    if (typeof c.sub !== 'string' || typeof c.sid !== 'string' || typeof c.exp !== 'number') return null
    return c.exp > nowSec ? c : null
  } catch {
    return null
  }
}
