import { Module } from '@nestjs/common'
import { HealthController } from './health/health.controller'
import { dbPoolProvider } from './db.provider'

/** Các module nghiệp vụ (apps/api/src/modules/<tên>) thêm vào đây từ S05. */
@Module({ controllers: [HealthController], providers: [dbPoolProvider] })
export class AppModule {}
