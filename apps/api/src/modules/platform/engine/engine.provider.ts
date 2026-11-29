/** Một PostingEngine dùng chung cho cả app, cài nhà cung cấp dịch vụ của platform. Module inject POSTING_ENGINE. */
import { PostingEngine } from '@kiot/posting-engine'
import { DB_POOL, type DbPool } from '../../../db.provider'
import { PlatformCancelPolicy, PlatformCodes, platformAuditSink, platformPeriodLock } from './providers'

export const POSTING_ENGINE = Symbol('POSTING_ENGINE')

export const postingEngineProvider = {
  provide: POSTING_ENGINE,
  inject: [DB_POOL, PlatformCancelPolicy, PlatformCodes],
  useFactory: (pool: DbPool, cancelPolicy: PlatformCancelPolicy, codes: PlatformCodes) =>
    new PostingEngine({
      pool,
      providers: { periodLock: platformPeriodLock, cancelPolicy, codes, audit: platformAuditSink },
    }),
}
