import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import pg from 'pg'

export const DB_POOL = Symbol('DB_POOL')
export type DbPool = pg.Pool
export type DbClient = pg.PoolClient

export const dbPoolProvider = {
  provide: DB_POOL,
  useFactory: (): DbPool => {
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/kiot',
      max: Number(process.env.DB_POOL_MAX ?? 20),
    })
    // Kết nối rảnh bị CSDL cắt (khởi động lại, xóa CSDL test…) không được làm sập tiến trình.
    pool.on('error', (e) => console.warn('[db] kết nối rảnh bị đóng:', e.message))
    // S20: kết nối ĐANG DÙNG bị cắt (CSDL khởi động lại / chuyển máy…) → pg phát 'error' trên client; không có người nghe thì cả
    // tiến trình API sập. Lệnh đang chạy vẫn nhận lỗi qua promise (giao dịch tự rollback), máy bán gửi lại cùng khóa.
    pool.on('connect', (c) => {
      c.on('error', (e) => console.warn('[db] kết nối đang dùng bị đóng:', e.message))
    })
    return pool
  },
}

/** Chạy fn trong 1 giao dịch (danh mục, thiết lập…). Chứng từ ghi sổ đi qua PostingEngine, không dùng hàm này. */
export async function withTx<T>(pool: DbPool, fn: (tx: DbClient) => Promise<T>): Promise<T> {
  const c = await pool.connect()
  try {
    await c.query('BEGIN')
    const r = await fn(c)
    await c.query('COMMIT')
    return r
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    c.release()
  }
}

/** Đóng pool khi app tắt (app.close()). */
@Injectable()
export class DbLifecycle implements OnModuleDestroy {
  constructor(@Inject(DB_POOL) private readonly pool: DbPool) {}
  async onModuleDestroy(): Promise<void> {
    await this.pool.end()
  }
}
