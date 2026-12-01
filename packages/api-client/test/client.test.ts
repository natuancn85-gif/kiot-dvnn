import { describe, expect, it } from 'vitest'
import { ApiClient, ApiError, browserStore } from '../src/client'

const client = (status: number, body: string) =>
  new ApiClient({ store: browserStore('t'), fetch: async () => new Response(body || null, { status }) })

const err = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return e as ApiError
  }
  throw new Error('không ném lỗi')
}

describe('ApiClient — máy chủ API không chạy', () => {
  it('proxy trả 500 rỗng (API chưa chạy) → NETWORK_ERROR, không phải "Lỗi hệ thống"', async () => {
    const e = await err(client(500, '').get('/api/v1/auth/me'))
    expect(e).toBeInstanceOf(ApiError)
    expect(e.code).toBe('NETWORK_ERROR')
  })
  it.each([502, 503, 504])('%i từ proxy → NETWORK_ERROR', async (s) => {
    const e = await err(client(s, '<html>Bad Gateway</html>').get('/api/v1/auth/me'))
    expect(e.code).toBe('NETWORK_ERROR')
  })
  it('500 có JSON của API giữ nguyên mã lỗi', async () => {
    const e = await err(client(500, JSON.stringify({ code: 'INTERNAL_ERROR', message: 'x' })).get('/a'))
    expect(e.code).toBe('INTERNAL_ERROR')
    expect(e.status).toBe(500)
  })
})
