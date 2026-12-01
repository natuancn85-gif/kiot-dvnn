/**
 * Việc nền của S18 chạy trong tiến trình API:
 * - worker tính lại giá vốn (cost_recalc_queue) — RECALC_WORKER=1/0 (mặc định bật, trừ khi chạy test);
 * - kiểm bất biến hằng đêm lúc 02:00 giờ Việt Nam — NIGHTLY_CHECK=1/0 (mặc định như trên).
 * Triển khai thật (S21) có thể tách tiến trình riêng dùng cùng các lớp này.
 */
import { Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common'
import { CostRecalcWorker } from '@kiot/posting-engine'
import { DB_POOL, type DbPool } from '../../../db.provider'
import { InvariantsService, NIGHTLY_REPLAY_SAMPLE } from './invariants.service'

const enabled = (v: string | undefined) => (v === undefined ? !process.env.VITEST : v === '1')

/** Số mili giây tới 02:00 (UTC+7) kế tiếp. */
export function msUntilNightly(now = new Date()): number {
  const vn = new Date(now.getTime() + 7 * 3600_000)
  const next = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), 2) - 7 * 3600_000
  const t = next > now.getTime() ? next : next + 86400_000
  return t - now.getTime()
}

@Injectable()
export class RecalcRuntime implements OnApplicationBootstrap, OnApplicationShutdown {
  private worker?: CostRecalcWorker
  private nightly?: NodeJS.Timeout

  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly invariants: InvariantsService,
  ) {}

  onApplicationBootstrap(): void {
    if (enabled(process.env.RECALC_WORKER)) {
      this.worker = new CostRecalcWorker({ pool: this.pool })
      this.worker.start(Number.parseInt(process.env.RECALC_INTERVAL_MS ?? '2000', 10))
    }
    if (enabled(process.env.NIGHTLY_CHECK)) this.scheduleNightly()
  }

  private scheduleNightly(): void {
    this.nightly = setTimeout(() => {
      void this.invariants
        .start('NIGHTLY', { replaySample: NIGHTLY_REPLAY_SAMPLE })
        .then((r) => r.done)
        .catch((e) => console.warn('[kiểm bất biến] lỗi:', (e as Error).message))
        .finally(() => this.scheduleNightly())
    }, msUntilNightly())
    this.nightly.unref?.()
  }

  onApplicationShutdown(): void {
    this.worker?.stop()
    if (this.nightly) clearTimeout(this.nightly)
  }
}
