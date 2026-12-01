/** Tạo CSDL riêng cho test giao diện (kiot_e2e): xóa → tạo → migrate → dữ liệu demo. */
import pg from 'pg'
import { migrate } from '@kiot/db-schema'
import { seed } from '@kiot/db-schema/seed'
import { E2E_DB_URL, adminUrl } from './env'

const admin = new pg.Client({ connectionString: adminUrl })
await admin.connect()
await admin.query(`DROP DATABASE IF EXISTS kiot_e2e WITH (FORCE)`)
await admin.query(`CREATE DATABASE kiot_e2e`)
await admin.end()
await migrate(E2E_DB_URL)
await seed(E2E_DB_URL)
console.log('E2E: đã tạo CSDL kiot_e2e')
