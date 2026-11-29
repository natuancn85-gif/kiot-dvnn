import pg from 'pg'

export const DB_POOL = Symbol('DB_POOL')
export type DbPool = Pick<pg.Pool, 'query' | 'end'>

export const dbPoolProvider = {
  provide: DB_POOL,
  useFactory: (): DbPool =>
    new pg.Pool({
      connectionString: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/kiot',
      max: 20,
    }),
}
