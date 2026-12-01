const base = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5432/postgres'
export const adminUrl = base
const u = new URL(base)
u.pathname = '/kiot_e2e'
export const E2E_DB_URL = u.toString()
export const API_PORT = 3310
export const WEB_PORT = 5310
export const POS_PORT = 5311
