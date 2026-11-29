/** Khóa bí mật từ biến môi trường. Production bắt buộc đặt; dev/test dùng giá trị mặc định. */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

function required(name: string, devDefault: string): string {
  const v = process.env[name]
  if (v) return v
  if (process.env.NODE_ENV === 'production') throw new Error(`Thiếu biến môi trường ${name}`)
  return devDefault
}

export const jwtSecret = () => required('JWT_SECRET', 'dev-only-jwt-secret-doi-khi-trien-khai')
const boxKey = () =>
  createHash('sha256').update(required('SECRET_BOX_KEY', 'dev-only-secret-box-key')).digest()

/** Mã hóa AES-256-GCM (dùng cho two_factor_secret). Kết quả: v1.<iv>.<tag>.<cipher> (base64url). */
export function seal(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', boxKey(), iv)
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return [
    'v1',
    iv.toString('base64url'),
    c.getAuthTag().toString('base64url'),
    enc.toString('base64url'),
  ].join('.')
}

export function open(sealed: string): string {
  const [v, iv, tag, enc] = sealed.split('.')
  if (v !== 'v1' || !iv || !tag || !enc) throw new Error('Định dạng bí mật không đúng')
  const d = createDecipheriv('aes-256-gcm', boxKey(), Buffer.from(iv, 'base64url'))
  d.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8')
}
