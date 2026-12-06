/**
 * Bộ ghi sổ — PostingEngine.post / cancel / replace (hợp đồng mục 4.2, tài liệu 12 §2–§4).
 * Thứ tự trong giao dịch: chống trùng → kiểm tĩnh → tạo dòng số dư thiếu + khóa (12 §3.1) → snapshot
 * → buildLedgerPlan → checkConstraints → saveDocument → ghi sổ, số dư, tổng hợp ngày, nhật ký, outbox → commit.
 */
import { createHash, randomUUID } from 'node:crypto'
import type pg from 'pg'
import { DomainError } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import {
  buildReversalPlan,
  cancelLockKeys,
  loadOriginal,
  markVouchersCancelled,
  unwindDocDebt,
} from './cancel'
import { assertNoActiveReturns } from './child-docs'
import { DailyAccumulator, type DocInfo, executePlan, finalizeTransaction } from './commit'
import { mergeLockKeys, orderLocks } from './lock-order'
import { acquireLocks } from './locks'
import { type EngineProviders, defaultProviders } from './providers'
import { revertDocSerials } from './serials'
import {
  RECALC_INLINE_LIMIT,
  type RecalcTarget,
  branchLockedAt,
  countFrom,
  enqueueTarget,
  recalcInline,
} from './recalc'
import type { LockedSnapshot } from './snapshot'
import { type TimeChangeInfo, type TimeChangeMeta, applyTimeChange } from './time-change'
import type {
  CancelMeta,
  DocumentHandler,
  HandlerCtx,
  LedgerPlan,
  PostMeta,
  PostResult,
  SavedDocRef,
  Tx,
  Violation,
} from './types'

export interface PostingEngineOptions {
  pool: pg.Pool
  providers?: Partial<EngineProviders>
  /** lock_timeout mỗi giao dịch (mặc định 3 giây — 12 §3.1). */
  lockTimeoutMs?: number
  /** Số lần thử lại khi deadlock / lỗi tuần tự hóa / hết giờ chờ khóa (mặc định 3). */
  maxRetries?: number
  /** S18: số dòng sổ tối đa tính lại ngay trong giao dịch (mặc định RECALC_INLINE_LIMIT = 500). */
  recalcInlineLimit?: number
}

const RETRYABLE = new Set(['40P01', '40001', '55P03'])

/** JSON ổn định (khóa sắp xếp) để băm nội dung lệnh — phát hiện dùng lại Idempotency-Key với nội dung khác. */
export function stableStringify(v: unknown): string {
  return JSON.stringify(v, (_k, val: unknown) => {
    if (val && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Date)) {
      const o = val as Record<string, unknown>
      return Object.fromEntries(
        Object.keys(o)
          .sort()
          .map((k) => [k, o[k]]),
      )
    }
    return val
  })
}

/** Mã khi sửa hóa đơn: HD000123 → HD000123.01 → HD000123.02 (QĐ-08). */
export function nextSuffixCode(code: string): string {
  const m = /^(.*)\.(\d{2,})$/.exec(code)
  if (!m) return `${code}.01`
  return `${m[1]}.${String(Number.parseInt(m[2]!, 10) + 1).padStart(m[2]!.length, '0')}`
}

interface DocRow {
  doc_type: string
  doc_id: string
  code: string
  version: number
  branch_id: string
  txn_time: Date
  status: 'POSTED' | 'CANCELLED'
  source: SavedDocRef['source']
  created_by: string
}
const toSaved = (r: DocRow): SavedDocRef => ({
  docType: r.doc_type,
  docId: r.doc_id,
  code: r.code,
  version: r.version,
  branchId: r.branch_id,
  txnTime: r.txn_time,
  status: r.status,
  source: r.source,
  createdBy: r.created_by,
})

export class PostingEngine {
  readonly providers: EngineProviders
  private readonly handlers = new Map<string, DocumentHandler<unknown>>()
  private readonly lockTimeoutMs: number
  private readonly maxRetries: number
  readonly recalcInlineLimit: number

  constructor(private readonly opts: PostingEngineOptions) {
    this.providers = { ...defaultProviders(), ...opts.providers }
    this.lockTimeoutMs = opts.lockTimeoutMs ?? 3000
    this.maxRetries = opts.maxRetries ?? 3
    this.recalcInlineLimit = opts.recalcInlineLimit ?? RECALC_INLINE_LIMIT
  }

  /** Đăng ký handler để hủy / sửa theo docType. */
  register<T>(h: DocumentHandler<T>): this {
    this.handlers.set(h.docType, h as DocumentHandler<unknown>)
    return this
  }

  // ───────────── Lệnh công khai ─────────────

  post<T>(handler: DocumentHandler<T>, doc: T, meta: PostMeta): Promise<PostResult> {
    if (!this.handlers.has(handler.docType)) this.register(handler)
    return this.run('POST', handler.docType, meta, { doc }, meta.branchId, (tx) =>
      this.doPost(tx, handler, doc, meta),
    )
  }

  /** Nhiều chứng từ, 1 giao dịch, 1 Idempotency-Key (CR-009). */
  postMany(
    items: { handler: DocumentHandler<unknown>; doc: unknown }[],
    meta: PostMeta,
  ): Promise<PostResult> {
    for (const it of items) if (!this.handlers.has(it.handler.docType)) this.register(it.handler)
    return this.run(
      'POST',
      items.map((i) => i.handler.docType).join('+'),
      meta,
      { docs: items.map((i) => i.doc) },
      meta.branchId,
      (tx) => this.doPostMany(tx, items, meta),
    )
  }

  cancel(docType: string, docId: string, meta: CancelMeta): Promise<PostResult> {
    return this.run(
      'CANCEL',
      docType,
      meta,
      { docId, reason: meta.reason, k: meta.cancelLinkedVouchers },
      undefined,
      (tx) => this.doCancel(tx, docType, docId, meta),
    )
  }

  replace<T>(handler: DocumentHandler<T>, oldDocId: string, newDoc: T, meta: PostMeta): Promise<PostResult> {
    if (!this.handlers.has(handler.docType)) this.register(handler)
    return this.run('REPLACE', handler.docType, meta, { oldDocId, newDoc }, meta.branchId, (tx) =>
      this.doReplace(tx, handler, oldDocId, newDoc, meta),
    )
  }

  /**
   * Đổi thời gian giao dịch (S18 — QĐ-02; quyền platform.txn_time.change kiểm ở API). Dời mọi dòng sổ sang giờ mới,
   * tính lại giá vốn từ min(giờ cũ, giờ mới): ≤ RECALC_INLINE_LIMIT dòng tính ngay, nhiều hơn chạy nền.
   */
  changeTxnTime(docType: string, docId: string, newTime: Date, meta: TimeChangeMeta): Promise<PostResult> {
    return this.run(
      'TIME_CHANGE',
      docType,
      meta,
      { docId, newTime: newTime.toISOString() },
      undefined,
      async (tx) => {
        const saved = await this.lockDocRow(tx, docType, docId)
        const info = await applyTimeChange(
          tx,
          this.providers,
          this.handlers.get(docType),
          saved,
          newTime,
          meta,
          {
            dryRun: false,
            inlineLimit: this.recalcInlineLimit,
          },
        )
        return {
          docId,
          code: saved.code,
          status: saved.status,
          version: saved.version,
          txnTime: info.newTime,
          warnings: [],
          timeChange: info,
        }
      },
    )
  }

  /** Xem trước đổi thời gian (chạy thử trong giao dịch rồi hủy — không ghi gì). */
  async previewTxnTime(
    docType: string,
    docId: string,
    newTime: Date,
    actorId: string,
  ): Promise<TimeChangeInfo> {
    const tx = await this.opts.pool.connect()
    try {
      await tx.query('BEGIN')
      await tx.query(`SELECT set_config('lock_timeout', $1, true)`, [`${this.lockTimeoutMs}ms`])
      const saved = await this.lockDocRow(tx, docType, docId)
      return await applyTimeChange(
        tx,
        this.providers,
        this.handlers.get(docType),
        saved,
        newTime,
        { clientUuid: 'preview', actorId },
        { dryRun: true, inlineLimit: this.recalcInlineLimit },
      )
    } finally {
      await tx.query('ROLLBACK').catch(() => {})
      tx.release()
    }
  }

  // ───────────── Giao dịch + chống trùng + thử lại ─────────────

  private async run(
    command: 'POST' | 'CANCEL' | 'REPLACE' | 'TIME_CHANGE',
    docType: string,
    meta: { clientUuid: string; actorId: string; deviceId?: string; deviceSeq?: number; bodyHash?: string },
    payload: unknown,
    _branchId: string | undefined,
    fn: (tx: Tx) => Promise<PostResult>,
  ): Promise<PostResult> {
    const hash = createHash('sha256').update(stableStringify({ command, docType, payload })).digest('hex')
    for (let attempt = 0; ; attempt++) {
      const tx = await this.opts.pool.connect()
      try {
        await tx.query('BEGIN')
        await tx.query(`SELECT set_config('lock_timeout', $1, true)`, [`${this.lockTimeoutMs}ms`])
        // Chống trùng (12 §2.3): bản ghi chèn trong CÙNG giao dịch → lệnh trùng đến song song phải chờ,
        // giao dịch đầu commit thì đọc được kết quả cũ; giao dịch đầu lỗi thì lệnh sau được làm lại từ đầu.
        const ins = await tx.query(
          `INSERT INTO processed_client_events(client_uuid, device_id, device_seq, actor_id, command, doc_type, status, request_hash,
             body_hash)
           VALUES ($1,$2,$3,$4,$5,$6,'IN_PROGRESS',$7,$8) ON CONFLICT (client_uuid) DO NOTHING RETURNING client_uuid`,
          [
            meta.clientUuid,
            meta.deviceId ?? null,
            meta.deviceSeq ?? null,
            meta.actorId,
            command,
            docType,
            hash,
            meta.bodyHash ?? null,
          ],
        )
        if (!ins.rowCount) {
          const old = await tx.query<{ status: string; response: PostResult | null; request_hash: string }>(
            `SELECT status, response, request_hash FROM processed_client_events WHERE client_uuid = $1`,
            [meta.clientUuid],
          )
          await tx.query('ROLLBACK')
          const o = old.rows[0]!
          if (o.request_hash !== hash)
            throw new DomainError('IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã dùng cho một lệnh khác')
          if (o.status === 'DONE' && o.response) return o.response
          throw new DomainError('IDEMPOTENCY_IN_PROGRESS', 'Lệnh trùng đang được xử lý')
        }
        const result = await fn(tx)
        await tx.query(
          `UPDATE processed_client_events SET status = 'DONE', doc_id = $2, response = $3, processed_at = now() WHERE client_uuid = $1`,
          [meta.clientUuid, result.docId, JSON.stringify(result)],
        )
        await tx.query('COMMIT')
        return result
      } catch (e) {
        await tx.query('ROLLBACK').catch(() => {})
        const code = (e as { code?: string }).code
        if (code && RETRYABLE.has(code) && attempt < this.maxRetries) continue
        if (code === '55P03')
          throw new DomainError(
            'IDEMPOTENCY_IN_PROGRESS',
            'Dữ liệu đang được giao dịch khác giữ — thử lại sau',
          )
        throw e
      } finally {
        tx.release()
      }
    }
  }

  private ctxOf(meta: {
    actorId: string
    branchId: string
    source: HandlerCtx['source']
    deviceId?: string
  }): HandlerCtx {
    return {
      actorId: meta.actorId,
      branchId: meta.branchId,
      source: meta.source,
      now: new Date(),
      ...(meta.deviceId ? { deviceId: meta.deviceId } : {}),
    }
  }

  private throwIf(violations: Violation[]): void {
    if (!violations.length) return
    const v = violations[0]!
    throw new DomainError(v.code, v.message, { ...v.details, violations })
  }

  /** Kiểm chung của bộ ghi sổ: chi vượt tồn quỹ tiền mặt (khi handler khai cashLimitFunds). */
  private engineChecks(plan: LedgerPlan, snap: LockedSnapshot, branchId: string): Violation[] {
    const out: Violation[] = []
    const delta = new Map<string, ReturnType<typeof toD>>()
    for (const c of plan.cash) {
      const k = `${c.fundId}|${branchId}`
      if (!snap.funds.has(k)) continue
      delta.set(k, (delta.get(k) ?? toD(0)).plus(c.direction === 'IN' ? c.amount : c.amount.neg()))
    }
    for (const [k, d] of delta) {
      const after = snap.funds.get(k)!.plus(d)
      if (d.lt(0) && after.lt(0))
        out.push({
          code: 'CASH_OVERDRAFT',
          message: 'Chi vượt tồn quỹ tiền mặt',
          details: { fund: k, after: after.toString() },
        })
    }
    return out
  }

  private async lockDocRow(tx: Tx, docType: string, docId: string): Promise<SavedDocRef> {
    const r = await tx.query<DocRow>(
      `SELECT doc_type, doc_id, code, version, branch_id, txn_time, status, source, created_by
       FROM posted_documents WHERE doc_type = $1 AND doc_id = $2 FOR UPDATE`,
      [docType, docId],
    )
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', `Không thấy chứng từ ${docType} ${docId}`)
    const saved = toSaved(r.rows[0])
    if (saved.status !== 'POSTED') throw new DomainError('DOC_STATUS_INVALID', 'Chứng từ đã hủy')
    return saved
  }

  /**
   * Hóa đơn offline ghi vào quá khứ (S18): có dòng sổ sau giờ bán → tính lại giá vốn từ giờ bán.
   * ≤ RECALC_INLINE_LIMIT dòng → tính ngay trong giao dịch (đang giữ khóa branch_costs); nhiều hơn → xếp hàng đợi chạy nền.
   */
  private async recalcBackdated(
    tx: Tx,
    plan: LedgerPlan,
    snap: LockedSnapshot,
    docId: string,
  ): Promise<void> {
    const targets: RecalcTarget[] = []
    const seen = new Set<string>()
    for (const l of plan.stock) {
      const { branchId } = snap.stock(l.warehouseId, l.productId)
      const k = `${branchId}|${l.productId}`
      if (seen.has(k)) continue
      seen.add(k)
      const later = await tx.query(
        `SELECT 1 FROM stock_movements WHERE product_id = $1 AND branch_id = $2 AND txn_time > $3 AND doc_id <> $4 LIMIT 1`,
        [l.productId, branchId, snap.txnTime, docId],
      )
      if (later.rowCount) targets.push({ productId: l.productId, branchId, fromTime: snap.txnTime })
    }
    if (!targets.length) return
    let rows = 0
    for (const t of targets) rows += await countFrom(tx, t)
    if (rows > this.recalcInlineLimit) {
      for (const t of targets) await enqueueTarget(tx, t, 'OFFLINE_BACKDATED')
      return
    }
    await recalcInline(tx, targets, {
      isLocked: (b, at) => branchLockedAt(tx, b, at),
      budget: this.recalcInlineLimit,
    })
  }

  // ───────────── POST ─────────────

  private async doPost<T>(tx: Tx, handler: DocumentHandler<T>, doc: T, meta: PostMeta): Promise<PostResult> {
    if (meta.txnTime && meta.source !== 'offline')
      throw new DomainError('VALIDATION_FAILED', 'Chỉ hóa đơn offline được mang giờ giao dịch riêng (QĐ-02)')
    handler.validateStatic(doc, this.ctxOf(meta))
    const snap = await acquireLocks(tx, orderLocks(handler.lockKeys(doc)), {
      ...(meta.source === 'offline' && meta.txnTime ? { txnTimeOverride: meta.txnTime } : {}),
    })
    snap.allowNegativeStock = await this.providers.stockPolicy.allowNegative(tx, meta.branchId)
    await this.providers.periodLock.assertOpen(tx, meta.branchId, snap.txnTime)
    const shiftId = await this.shiftOf(tx, meta, snap.txnTime)
    const acc = new DailyAccumulator()
    const { result, plan } = await this.postOne(tx, handler, doc, meta, snap, acc, shiftId)
    await finalizeTransaction(tx, snap, acc)
    if (meta.source === 'offline') await this.recalcBackdated(tx, plan, snap, result.docId)
    return result
  }

  /**
   * Ghi nhiều chứng từ trong CÙNG 1 giao dịch (CR-009 — đổi hàng = phiếu trả + hóa đơn mới): khóa gộp một lượt theo thứ tự chuẩn,
   * chứng từ sau dựng trên số dư SAU chứng từ trước (hàng khách trả bán lại được ngay). Kết quả = chứng từ đầu + `related`.
   */
  private async doPostMany(
    tx: Tx,
    items: { handler: DocumentHandler<unknown>; doc: unknown }[],
    meta: PostMeta,
  ): Promise<PostResult> {
    if (meta.txnTime)
      throw new DomainError('VALIDATION_FAILED', 'Ghi nhiều chứng từ không mang giờ giao dịch riêng')
    if (!items.length) throw new DomainError('VALIDATION_FAILED', 'Không có chứng từ nào để ghi')
    const ctx = this.ctxOf(meta)
    for (const it of items) it.handler.validateStatic(it.doc, ctx)
    const keys = items.map((it) => it.handler.lockKeys(it.doc)).reduce((a, b) => mergeLockKeys(a, b))
    const snap = await acquireLocks(tx, orderLocks(keys))
    snap.allowNegativeStock = await this.providers.stockPolicy.allowNegative(tx, meta.branchId)
    await this.providers.periodLock.assertOpen(tx, meta.branchId, snap.txnTime)
    const shiftId = await this.shiftOf(tx, meta, snap.txnTime)
    const acc = new DailyAccumulator()
    const results: PostResult[] = []
    for (const it of items)
      results.push((await this.postOne(tx, it.handler, it.doc, meta, snap, acc, shiftId)).result)
    await finalizeTransaction(tx, snap, acc)
    const [first, ...others] = results
    return {
      ...first!,
      warnings: results.flatMap((r) => r.warnings),
      related: others.map((r, i) => ({
        docType: items[i + 1]!.handler.docType,
        docId: r.docId,
        code: r.code,
      })),
    }
  }

  /** Dựng + kiểm + ghi 1 chứng từ trên ảnh chụp đã khóa (dùng chung post / postMany). */
  private async postOne<T>(
    tx: Tx,
    handler: DocumentHandler<T>,
    doc: T,
    meta: PostMeta,
    snap: LockedSnapshot,
    acc: DailyAccumulator,
    shiftId: string | null,
  ): Promise<{ result: PostResult; plan: LedgerPlan }> {
    const ctx = this.ctxOf(meta)
    const plan = handler.buildLedgerPlan(doc, snap, ctx)
    this.throwIf([
      ...handler.checkConstraints(doc, plan, snap, ctx),
      ...this.engineChecks(plan, snap, meta.branchId),
    ])

    const id = handler.presetId?.(doc) ?? randomUUID()
    const code =
      handler.presetCode?.(doc) ?? (await this.providers.codes.next(tx, handler.docType, meta.branchId))
    await tx.query(
      `INSERT INTO posted_documents(doc_type, doc_id, code, version, branch_id, txn_time, status, source, client_uuid, created_by)
       VALUES ($1,$2,$3,1,$4,$5,'POSTED',$6,$7,$8)`,
      [handler.docType, id, code, meta.branchId, snap.txnTime, meta.source, meta.clientUuid, meta.actorId],
    )
    await handler.saveDocument(tx, doc, { id, code, version: 1, txnTime: snap.txnTime, shiftId })

    const info: DocInfo = {
      docType: handler.docType,
      docId: id,
      code,
      version: 1,
      branchId: meta.branchId,
      txnTime: snap.txnTime,
      actorId: meta.actorId,
      source: meta.source,
      shiftId,
      ...(meta.deviceId ? { deviceId: meta.deviceId } : {}),
    }
    plan.outbox.push({
      type: 'document.posted',
      payload: {
        docType: handler.docType,
        docId: id,
        branchId: meta.branchId,
        txnTime: snap.txnTime.toISOString(),
      },
      dedupeKey: `document.posted:${handler.docType}:${id}:1`,
    })
    const warnings = await executePlan(tx, snap, plan, info, this.providers, acc)
    await this.providers.audit.write(tx, {
      userId: meta.actorId,
      branchId: meta.branchId,
      ...(meta.deviceId ? { deviceId: meta.deviceId } : {}),
      module: 'posting',
      action: 'POST',
      entityType: handler.docType,
      entityId: id,
      entityCode: code,
    })
    return {
      result: {
        docId: id,
        code,
        status: 'POSTED',
        version: 1,
        txnTime: snap.txnTime.toISOString(),
        warnings,
      },
      plan,
    }
  }

  // ───────────── CANCEL ─────────────

  private async doCancel(tx: Tx, docType: string, docId: string, meta: CancelMeta): Promise<PostResult> {
    if (!meta.reason?.trim()) throw new DomainError('VALIDATION_FAILED', 'Hủy chứng từ bắt buộc ghi lý do')
    const handler = this.handlers.get(docType)
    if (!handler) throw new Error(`Chưa đăng ký handler cho ${docType}`)
    // 0. Dòng đầu của chính chứng từ khóa trước tiên.
    const saved = await this.lockDocRow(tx, docType, docId)
    const orig = await loadOriginal(tx, docType, docId)
    const snap = await acquireLocks(tx, orderLocks(cancelLockKeys(orig, meta)))
    const ctx = this.ctxOf({
      actorId: meta.actorId,
      branchId: saved.branchId,
      source: 'web',
      ...(meta.deviceId ? { deviceId: meta.deviceId } : {}),
    })
    snap.allowNegativeStock = await this.providers.stockPolicy.allowNegative(tx, saved.branchId)
    await this.providers.periodLock.assertOpen(tx, saved.branchId, saved.txnTime)
    await this.providers.periodLock.assertOpen(tx, saved.branchId, snap.txnTime)
    await this.providers.cancelPolicy.check(tx, meta.actorId, saved, snap.txnTime, {
      action: 'CANCEL',
      reason: meta.reason,
    })
    // Phiếu đảo thuộc ca đang mở của NGƯỜI HỦY (ca cũ đã đóng giữ nguyên).
    const shiftId = await this.providers.shift.resolve(tx, {
      actorId: meta.actorId,
      branchId: saved.branchId,
      at: snap.txnTime,
      source: 'web',
      required: false,
    })
    const rev = buildReversalPlan(orig, snap, saved, meta)
    await assertNoActiveReturns(tx, docType, docId, saved.code, 'cancel') // CR-044 — trước "tồn không đủ" để báo đúng lý do
    this.throwIf([...(handler.checkCancel?.(saved, snap, ctx) ?? []), ...rev.violations])

    await unwindDocDebt(tx, docType, docId, snap.txnTime, { docType, docId })
    rev.plan.outbox.push({
      type: 'document.cancelled',
      payload: {
        docType,
        docId,
        reason: meta.reason,
        actorId: meta.actorId,
        cancelledAt: snap.txnTime.toISOString(),
      },
      dedupeKey: `document.cancelled:${docType}:${docId}:${saved.version}`,
    })
    const acc = new DailyAccumulator()
    const info: DocInfo = {
      ...this.infoOf(saved),
      txnTime: snap.txnTime,
      actorId: meta.actorId,
      source: 'web',
      shiftId,
    }
    const warnings = await executePlan(tx, snap, rev.plan, info, this.providers, acc)
    await revertDocSerials(tx, saved.docType, saved.docId) // CR-035: serial về trạng thái trước
    if (meta.cancelLinkedVouchers)
      await markVouchersCancelled(
        tx,
        orig.vouchers.map((v) => v.id),
        meta.actorId,
        snap.txnTime,
      )
    await finalizeTransaction(tx, snap, acc)
    await tx.query(
      `UPDATE posted_documents SET status = 'CANCELLED', cancelled_at = $3, cancelled_by = $4, cancel_reason = $5
       WHERE doc_type = $1 AND doc_id = $2`,
      [docType, docId, snap.txnTime, meta.actorId, meta.reason],
    )
    await handler.onCancelled?.(tx, saved, { at: snap.txnTime, reason: meta.reason })
    await this.providers.audit.write(tx, {
      userId: meta.actorId,
      branchId: saved.branchId,
      module: 'posting',
      action: 'CANCEL',
      entityType: docType,
      entityId: docId,
      entityCode: saved.code,
      after: { reason: meta.reason, keptVouchers: rev.keptVouchers },
    })
    return {
      docId,
      code: saved.code,
      status: 'CANCELLED',
      version: saved.version,
      txnTime: snap.txnTime.toISOString(),
      warnings,
    }
  }

  /** Ca chứa chứng từ (S16, CR-012) — gọi sau khi khóa. */
  private shiftOf(tx: Tx, meta: PostMeta, at: Date): Promise<string | null> {
    return this.providers.shift.resolve(tx, {
      actorId: meta.actorId,
      branchId: meta.branchId,
      at,
      source: meta.source,
      required: meta.requireShift ?? false,
    })
  }

  private infoOf(saved: SavedDocRef): Omit<DocInfo, 'txnTime' | 'actorId' | 'source'> {
    return {
      docType: saved.docType,
      docId: saved.docId,
      code: saved.code,
      version: saved.version,
      branchId: saved.branchId,
    }
  }

  // ───────────── REPLACE (sửa = hủy + tạo mới, cùng giao dịch, cùng thời điểm sửa) ─────────────

  private async doReplace<T>(
    tx: Tx,
    handler: DocumentHandler<T>,
    oldDocId: string,
    newDoc: T,
    meta: PostMeta,
  ): Promise<PostResult> {
    if (meta.txnTime)
      throw new DomainError('VALIDATION_FAILED', 'Sửa chứng từ luôn mang thời điểm sửa (QĐ-11)')
    const ctx = this.ctxOf(meta)
    handler.validateStatic(newDoc, ctx)
    const saved = await this.lockDocRow(tx, handler.docType, oldDocId)
    if (saved.branchId !== meta.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Không sửa được chứng từ chi nhánh khác')
    const orig = await loadOriginal(tx, handler.docType, oldDocId)
    const keys = mergeLockKeys(cancelLockKeys(orig, { cancelLinkedVouchers: true }), handler.lockKeys(newDoc))
    const snap = await acquireLocks(tx, orderLocks(keys))
    const initialOnHand = new Map([...snap.stocks].map(([k, v]) => [k, v.onHand]))
    snap.allowNegativeStock = await this.providers.stockPolicy.allowNegative(tx, saved.branchId)
    await this.providers.periodLock.assertOpen(tx, saved.branchId, saved.txnTime)
    await this.providers.periodLock.assertOpen(tx, saved.branchId, snap.txnTime)
    await this.providers.cancelPolicy.check(tx, meta.actorId, saved, snap.txnTime, {
      action: 'REPLACE',
    })
    const shiftId = await this.shiftOf(tx, meta, snap.txnTime)
    const rev = buildReversalPlan(
      orig,
      snap,
      saved,
      { cancelLinkedVouchers: true },
      { countCancelled: false },
    )
    this.throwIf(handler.checkCancel?.(saved, snap, ctx) ?? [])
    await assertNoActiveReturns(tx, handler.docType, oldDocId, saved.code, 'replace') // CR-044
    // Tồn lúc hủy bản cũ có thể âm tạm thời (vd. sửa phiếu nhập giảm SL nhưng hàng đã bán) → kiểm cả gói ở cuối.

    const policy = handler.replaceCodePolicy ?? 'SUFFIX'
    const keep = policy === 'KEEP_WITH_VERSION'
    const newId = keep ? oldDocId : (handler.presetId?.(newDoc) ?? randomUUID())
    const newCode = keep ? saved.code : nextSuffixCode(saved.code)
    const newVersion = keep ? saved.version + 1 : 1

    await unwindDocDebt(tx, handler.docType, oldDocId, snap.txnTime, {
      docType: handler.docType,
      docId: newId,
    })
    const acc = new DailyAccumulator()
    const oldInfo: DocInfo = {
      ...this.infoOf(saved),
      txnTime: snap.txnTime,
      actorId: meta.actorId,
      source: meta.source,
      shiftId,
    }
    const warnings = await executePlan(tx, snap, rev.plan, oldInfo, this.providers, acc)
    await revertDocSerials(tx, saved.docType, saved.docId) // CR-035: serial về trạng thái trước
    await markVouchersCancelled(
      tx,
      orig.vouchers.map((v) => v.id),
      meta.actorId,
      snap.txnTime,
    )

    // Bản mới dựng trên số dư SAU khi đã đảo bản cũ.
    const plan = handler.buildLedgerPlan(newDoc, snap, ctx)
    this.throwIf([
      ...handler.checkConstraints(newDoc, plan, snap, ctx),
      ...this.engineChecks(plan, snap, meta.branchId),
    ])

    if (keep) {
      await tx.query(
        `UPDATE posted_documents SET version = $3, txn_time = $4 WHERE doc_type = $1 AND doc_id = $2`,
        [handler.docType, oldDocId, newVersion, snap.txnTime],
      )
    } else {
      await tx.query(
        `UPDATE posted_documents SET status = 'CANCELLED', cancelled_at = $3, cancelled_by = $4, cancel_reason = $5,
           replaced_by_doc_id = $6 WHERE doc_type = $1 AND doc_id = $2`,
        [handler.docType, oldDocId, snap.txnTime, meta.actorId, `Sửa thành ${newCode}`, newId],
      )
      await tx.query(
        `INSERT INTO posted_documents(doc_type, doc_id, code, version, branch_id, txn_time, status, source, client_uuid,
           created_by, replaces_doc_id) VALUES ($1,$2,$3,1,$4,$5,'POSTED',$6,$7,$8,$9)`,
        [
          handler.docType,
          newId,
          newCode,
          meta.branchId,
          snap.txnTime,
          meta.source,
          meta.clientUuid,
          meta.actorId,
          oldDocId,
        ],
      )
      await handler.onCancelled?.(tx, saved, {
        at: snap.txnTime,
        reason: `Sửa thành ${newCode}`,
        replacedByDocId: newId,
      })
    }
    await handler.saveDocument(tx, newDoc, {
      id: newId,
      code: newCode,
      version: newVersion,
      txnTime: snap.txnTime,
      replacesDocId: oldDocId,
      shiftId,
    })
    plan.outbox.push(
      {
        type: 'document.cancelled',
        payload: { docType: handler.docType, docId: oldDocId, reason: 'REPLACED', actorId: meta.actorId },
        dedupeKey: `document.cancelled:${handler.docType}:${oldDocId}:${saved.version}`,
      },
      {
        type: 'document.posted',
        payload: {
          docType: handler.docType,
          docId: newId,
          branchId: meta.branchId,
          txnTime: snap.txnTime.toISOString(),
        },
        dedupeKey: `document.posted:${handler.docType}:${newId}:${newVersion}`,
      },
    )
    const newInfo: DocInfo = {
      docType: handler.docType,
      docId: newId,
      code: newCode,
      version: newVersion,
      branchId: meta.branchId,
      txnTime: snap.txnTime,
      actorId: meta.actorId,
      source: meta.source,
      shiftId,
    }
    warnings.push(...(await executePlan(tx, snap, plan, newInfo, this.providers, acc)))
    // Kiểm tồn của cả gói sau khi đảo bản cũ + ghi bản mới.
    // CR-058 (E1): chi nhánh bật "bán khi hết tồn" (CR-032) thì sửa chứng từ cũng được làm âm kho như lúc tạo.
    const neg: Violation[] = []
    for (const [k, s] of snap.stocks)
      if (!snap.allowNegativeStock && s.onHand.lt(0) && s.onHand.lt(initialOnHand.get(k) ?? s.onHand))
        neg.push({
          code: 'STOCK_INSUFFICIENT',
          message: 'Sửa chứng từ làm tồn âm',
          details: { warehouseId: s.warehouseId, productId: s.productId, onHand: s.onHand.toString() },
        })
    this.throwIf(neg)
    await finalizeTransaction(tx, snap, acc)
    await this.providers.audit.write(tx, {
      userId: meta.actorId,
      branchId: meta.branchId,
      module: 'posting',
      action: 'REPLACE',
      entityType: handler.docType,
      entityId: newId,
      entityCode: newCode,
      after: { replaces: oldDocId, version: newVersion },
    })
    return {
      docId: newId,
      code: newCode,
      status: 'POSTED',
      version: newVersion,
      txnTime: snap.txnTime.toISOString(),
      warnings,
    }
  }
}
