/** Một PostingEngine dùng chung cho cả app, cài nhà cung cấp dịch vụ của platform. Module inject POSTING_ENGINE. */
import { PostingEngine } from '@kiot/posting-engine'
import { DB_POOL, type DbPool } from '../../../db.provider'
import {
  PlatformCancelPolicy,
  PlatformCodes,
  PlatformShiftProvider,
  platformAuditSink,
  platformPeriodLock,
} from './providers'

export const POSTING_ENGINE = Symbol('POSTING_ENGINE')

export const postingEngineProvider = {
  provide: POSTING_ENGINE,
  inject: [DB_POOL, PlatformCancelPolicy, PlatformCodes, PlatformShiftProvider],
  useFactory: (
    pool: DbPool,
    cancelPolicy: PlatformCancelPolicy,
    codes: PlatformCodes,
    shift: PlatformShiftProvider,
  ) =>
    new PostingEngine({
      pool,
      providers: { periodLock: platformPeriodLock, cancelPolicy, codes, audit: platformAuditSink, shift },
    }),
}
