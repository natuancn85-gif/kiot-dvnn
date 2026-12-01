import { v7 } from 'uuid'

/** id mới: UUID v7 (01-csdl-gd1 — ứng dụng sinh, sắp theo thời gian). */
export const newId = (): string => v7()

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID_RE.test(s)
