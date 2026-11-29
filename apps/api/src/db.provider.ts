import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common'
import pg from 'pg'

export const DB_POOL = Symbol('DB_POOL')
export type DbPool = Pick<pg.Pool, 'query' | 'end'>

export const dbPoolProvider = {
  provide: DB_POOL,
  useFactory: (): DbPool => {
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/kiot',
      max: 20,
    })
    // Kết nối rảnh bị CSDL cắt (khởi động lại, xóa CSDL test…) không được làm sập tiến trình.
    pool.on('error', (e) => console.warn('[db] kết nối rảnh bị đóng:', e.message))
    return pool
  },
}

/** Đóng pool khi app tắt (app.close()). */
@Injectable()
export class DbLifecycle implements OnModuleDestroy {
  constructor(@Inject(DB_POOL) private readonly pool: DbPool) {}
  async onModuleDestroy(): Promise<void> {
    await this.pool.end()
  }
}
