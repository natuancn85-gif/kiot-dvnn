import { Global, Module } from '@nestjs/common'
import { DB_POOL, DbLifecycle, dbPoolProvider } from './db.provider'

/** Pool CSDL dùng chung cho mọi module (inject DB_POOL). */
@Global()
@Module({ providers: [dbPoolProvider, DbLifecycle], exports: [DB_POOL] })
export class DbModule {}
