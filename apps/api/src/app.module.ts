import { Module } from '@nestjs/common'
import { HealthController } from './health/health.controller'
import { DbLifecycle, dbPoolProvider } from './db.provider'

/** Các module nghiệp vụ (apps/api/src/modules/<tên>) thêm vào đây từ S05. */
@Module({ controllers: [HealthController], providers: [dbPoolProvider, DbLifecycle] })
export class AppModule {}
