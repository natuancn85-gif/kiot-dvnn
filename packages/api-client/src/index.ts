/**
 * Client API dùng chung web + POS (S06).
 * - Kiểu dữ liệu GỬI LÊN: sinh từ apps/api/openapi.json (`pnpm gen:api` → generated/schema.ts).
 * - Kiểu TRẢ VỀ: dto.ts (khai tay).
 */
import type { components } from './generated/schema'

export type { paths, components, operations } from './generated/schema'
export type Schemas = components['schemas']
/** Kiểu body gửi lên theo tên DTO trong OpenAPI, vd. Body<'CreateUserDto'>. */
export type Body<K extends keyof Schemas> = Schemas[K]
export * from './dto'
export * from './dto-nhan-vien'
export {
  ApiClient,
  ApiError,
  browserStore,
  path,
  type ApiClientOptions,
  type ClientErrorCode,
  type RequestOptions,
  type SessionStore,
} from './client'
export { isNativeApp, normalizeServer, serverBase, setServerBase } from './server'

export const API_BASE = '/api/v1'
