/**
 * Kiểm bất biến trên dữ liệu thật (12 §8 — S18): hằng đêm (mẫu 200 cặp hàng × chi nhánh cho bất biến 9) và khi Chủ cửa hàng
 * bấm chạy. Kết quả lưu invariant_runs; sai lệch chỉ BÁO, không tự sửa.
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { defaultInvariants } from '@kiot/posting-engine'
import { DB_POOL, type DbPool } from '../../../db.provider'
import { newId } from '../common/ids'

export const NIGHTLY_REPLAY_SAMPLE = 200
/** Lưu tối đa chừng này sai lệch mỗi lần chạy (đủ để lần ra; tổng số vẫn đúng). */
const KEEP_PROBLEMS = 200

export interface InvariantRunDto {
  id: string
  trigger: 'NIGHTLY' | 'MANUAL'
  status: 'RUNNING' | 'OK' | 'PROBLEMS' | 'FAILED'
  startedAt: string
  finishedAt: string | null
  replaySample: number | null
  problemCount: number
  problems: { invariant: string; message: string; details: Record<string, unknown> }[]
  error: string | null
}

interface RunRow {
  id: string
  trigger: InvariantRunDto['trigger']
  status: InvariantRunDto['status']
  started_at: Date
  finished_at: Date | null
  replay_sample: number | null
  problem_count: number | null
  problems: InvariantRunDto['problems'] | null
  error: string | null
}

const toDto = (r: RunRow): InvariantRunDto => ({
  id: r.id,
  trigger: r.trigger,
  status: r.status,
  startedAt: new Date(r.started_at).toISOString(),
  finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null,
  replaySample: r.replay_sample ?? null,
  problemCount: r.problem_count ?? 0,
  problems: r.problems ?? [],
  error: r.error ?? null,
})

@Injectable()
export class InvariantsService {
  constructor(@Inject(DB_POOL) private readonly pool: DbPool) {}

  async lastRun(): Promise<InvariantRunDto | null> {
    const r = await this.pool.query<RunRow>(`SELECT * FROM invariant_runs ORDER BY started_at DESC LIMIT 1`)
    return r.rows[0] ? toDto(r.rows[0]) : null
  }

  async get(id: string): Promise<InvariantRunDto> {
    const r = await this.pool.query<RunRow>(`SELECT * FROM invariant_runs WHERE id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không có lần kiểm này')
    return toDto(r.rows[0])
  }

  /**
   * Bắt đầu 1 lần kiểm (chạy nền). Đang có lần chạy dở (< 1 giờ) → trả lần đó.
   * `replaySample` bỏ trống = chạy lại toàn bộ (chậm với dữ liệu lớn).
   */
  async start(
    trigger: 'NIGHTLY' | 'MANUAL',
    o: { startedBy?: string; replaySample?: number } = {},
  ): Promise<{ run: InvariantRunDto; done: Promise<InvariantRunDto> }> {
    const busy = await this.pool.query<RunRow>(
      `SELECT * FROM invariant_runs WHERE status = 'RUNNING' AND started_at > now() - interval '1 hour'
       ORDER BY started_at DESC LIMIT 1`,
    )
    if (busy.rows[0]) {
      const run = toDto(busy.rows[0])
      return { run, done: Promise.resolve(run) }
    }
    const id = newId()
    const ins = await this.pool.query<RunRow>(
      `INSERT INTO invariant_runs(id, trigger, replay_sample, status, started_by)
       VALUES ($1, $2, $3, 'RUNNING', $4) RETURNING *`,
      [id, trigger, o.replaySample ?? null, o.startedBy ?? null],
    )
    const done = this.execute(id, o.replaySample)
    return { run: toDto(ins.rows[0]!), done }
  }

  private async execute(id: string, replaySample?: number): Promise<InvariantRunDto> {
    try {
      const reg = defaultInvariants(replaySample ? { replaySample } : {})
      const problems = await reg.runAll(this.pool)
      await this.pool.query(
        `UPDATE invariant_runs SET status = $2, finished_at = now(), problem_count = $3, problems = $4 WHERE id = $1`,
        [
          id,
          problems.length ? 'PROBLEMS' : 'OK',
          problems.length,
          JSON.stringify(problems.slice(0, KEEP_PROBLEMS)),
        ],
      )
    } catch (e) {
      await this.pool
        .query(`UPDATE invariant_runs SET status = 'FAILED', finished_at = now(), error = $2 WHERE id = $1`, [
          id,
          (e as Error).message?.slice(0, 2000) ?? String(e),
        ])
        .catch(() => {})
    }
    return this.get(id)
  }
}
