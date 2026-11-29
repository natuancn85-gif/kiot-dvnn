/** Ai đang gọi API (gắn vào request bởi AccessGuard). */
export interface AuthContext {
  userId: string
  sessionId: string
  deviceId?: string
  isOwner: boolean
  /** Chi nhánh đang làm việc (header X-Branch-Id) — đã kiểm người dùng thuộc chi nhánh. */
  branchId?: string
  /** Quyền hiệu lực ở branchId (rỗng nếu không có X-Branch-Id). */
  permissions: ReadonlySet<string>
  ip?: string
}

export interface ApiRequest {
  method: string
  headers: Record<string, string | string[] | undefined>
  ip?: string
  auth?: AuthContext
}

export const header = (req: ApiRequest, name: string): string | undefined => {
  const v = req.headers[name.toLowerCase()]
  return Array.isArray(v) ? v[0] : v
}
