/**
 * CR-050: quyền "Xem điện thoại" của Khách hàng / Nhà cung cấp (như KiotViet). Không có quyền → số điện thoại trả ra bị che
 * (chỉ còn 3 số cuối); khi sửa, ô điện thoại bị bỏ qua (giữ số cũ) để số đã che không ghi đè số thật. Vẫn tìm được theo SĐT.
 */
import type { AuthContext } from '../platform'

export type PhoneKind = 'customer' | 'supplier'

export function canSeePhone(a: AuthContext, kind: PhoneKind): boolean {
  return a.isOwner || a.permissions.has(`partners.${kind}.phone`)
}

export function maskPhone(p: string | null | undefined): string | null {
  if (!p) return p ?? null
  return p.length <= 3 ? '***' : '*'.repeat(p.length - 3) + p.slice(-3)
}

type WithPhone = { phone?: string | null; subPhone?: string | null }

export function maskPartner<T extends WithPhone>(a: AuthContext, kind: PhoneKind, x: T): T {
  if (canSeePhone(a, kind)) return x
  const out = { ...x }
  if ('phone' in x) out.phone = maskPhone(x.phone)
  if ('subPhone' in x) out.subPhone = maskPhone(x.subPhone)
  return out
}

export function maskPage<T extends WithPhone, P extends { items: T[] }>(
  a: AuthContext,
  kind: PhoneKind,
  p: P,
): P {
  if (canSeePhone(a, kind)) return p
  return { ...p, items: p.items.map((x) => maskPartner(a, kind, x)) }
}

/** Sửa khách / NCC khi không được xem SĐT: bỏ ô điện thoại (service giữ số cũ khi trường là undefined). */
export function dropPhoneIfHidden<B extends WithPhone>(a: AuthContext, kind: PhoneKind, b: B): B {
  if (canSeePhone(a, kind)) return b
  return { ...b, phone: undefined, subPhone: undefined }
}
