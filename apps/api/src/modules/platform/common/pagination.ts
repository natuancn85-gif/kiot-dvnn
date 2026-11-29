/** Phân trang con trỏ (hợp đồng mục 5): `?cursor=&limit=` → `{ items, nextCursor }`. */
import { DomainError } from '@kiot/contracts'

export interface Page<T> {
  items: T[]
  nextCursor: string | null
}

export function pageLimit(raw?: string | number): number {
  if (raw === undefined || raw === '') return 50
  const n = typeof raw === 'number' ? raw : Number.parseInt(raw, 10)
  if (!Number.isInteger(n) || n < 1) throw new DomainError('VALIDATION_FAILED', 'limit phải là số nguyên ≥ 1')
  return n > 100 ? 100 : n
}

export function encodeCursor(v: unknown): string {
  return Buffer.from(JSON.stringify(v), 'utf8').toString('base64url')
}

export function decodeCursor<T>(c?: string): T | undefined {
  if (!c) return undefined
  try {
    return JSON.parse(Buffer.from(c, 'base64url').toString('utf8')) as T
  } catch {
    throw new DomainError('VALIDATION_FAILED', 'cursor không hợp lệ')
  }
}

/** Lấy limit + 1 dòng để biết còn trang sau; trả về trang + con trỏ từ dòng cuối. */
export function toPage<R, T>(
  rows: R[],
  limit: number,
  map: (r: R) => T,
  cursorOf: (r: R) => unknown,
): Page<T> {
  const more = rows.length > limit
  const slice = more ? rows.slice(0, limit) : rows
  return {
    items: slice.map(map),
    nextCursor: more ? encodeCursor(cursorOf(slice[slice.length - 1]!)) : null,
  }
}
