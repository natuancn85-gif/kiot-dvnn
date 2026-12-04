/**
 * Hóa đơn điện tử (CR-037, đặc tả 11 / I1 — học theo KiotViet: kết nối nhà cung cấp, phát hành từ hóa đơn bán, tự phát hành khi bán).
 *
 * Luồng phát hành:
 * 1. Yêu cầu (người dùng hoặc tự động): trong 1 giao dịch — UPDATE có điều kiện `invoices.e_invoice_status` → PROCESSING
 *    (chỉ hóa đơn COMPLETED và đang NONE / DRAFT / ERROR; tranh chấp với hủy / sửa hóa đơn thì 1 bên thắng — 12 §4.1)
 *    + ghi `einvoice_documents` PENDING kèm nội dung gửi. Commit.
 * 2. Gửi nhà cung cấp NGOÀI giao dịch (luật cứng: không gọi dịch vụ ngoài trong giao dịch). Nhận chỗ bằng `claimed_until`
 *    để API và việc nền không cùng gửi. Thành công → ISSUED (hóa đơn bị chặn hủy / sửa — QĐ-11).
 *    Lỗi mạng → giữ PENDING, việc nền gửi lại (tối đa 5 lần, giãn dần). Lỗi dữ liệu / quá số lần → ERROR (hủy / sửa được lại).
 * 3. Nhà cung cấp chống trùng theo id chứng từ HĐĐT → gửi lại không tạo 2 hóa đơn.
 */
import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import { AuditService, type AuthContext, EventBus, newId, openSecret, sealSecret } from '../platform'
import { listInvoicesForEInvoice, readInvoiceForEInvoice, type EInvoiceBuyer } from '../sales'
import {
  type EInvoiceAccountInfo,
  type EInvoicePayload,
  PROVIDERS,
  ProviderError,
  TAX_CODE_RE,
  providerFor,
} from './einvoice/providers'

export const MAX_ATTEMPTS = 5
const CLAIM_SECONDS = 120

export interface EInvoiceAccountDto {
  id: string
  name: string
  provider: string
  providerName: string
  taxCode: string
  templateCode: string | null
  series: string
  branchIds: string[] | null
  autoIssue: boolean
  status: 'ACTIVE' | 'INACTIVE'
  /** Các ô kết nối đã nhập (không trả giá trị — mật khẩu không bao giờ ra API). */
  configKeys: string[]
}
export interface EInvoiceAccountInput {
  name: string
  provider: string
  taxCode: string
  templateCode?: string | null
  series: string
  branchIds?: string[] | null
  autoIssue?: boolean
  status?: 'ACTIVE' | 'INACTIVE'
  config?: Record<string, string>
}
export interface EInvoiceDocDto {
  id: string
  invoiceId: string
  invoiceCode: string
  accountId: string
  accountName: string
  provider: string
  status: 'PENDING' | 'ISSUED' | 'ERROR'
  buyer: EInvoiceBuyer
  total: string
  vatTotal: string
  templateCode: string | null
  series: string | null
  invoiceNo: string | null
  lookupCode: string | null
  issuedAt: string | null
  errorMessage: string | null
  attempts: number
  createdAt: string
  payload?: unknown
}
export interface IssueOutcome {
  invoiceId: string
  documentId: string | null
  status: 'PENDING' | 'ISSUED' | 'ERROR' | 'SKIPPED'
  message: string | null
}

type Actor = AuthContext | null

@Injectable()
export class EInvoiceService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger('einvoice')
  private timer?: NodeJS.Timeout

  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly events: EventBus,
  ) {}

  onModuleInit(): void {
    // Tự phát hành khi bán: nghe sự kiện hóa đơn đã ghi sổ (cần việc nền sự kiện — dịch vụ viec-nen).
    this.events.on('document.posted', 'accounting.einvoice-auto', async (e) => {
      const p = e.payload as { docType?: string; docId?: string; branchId?: string }
      if ((p.docType === 'HD' || p.docType === 'HDO') && p.docId && p.branchId)
        await this.autoIssue(p.docId, p.branchId)
    })
    if (process.env.OUTBOX_WORKER === '1') {
      this.timer = setInterval(() => {
        void this.processDue().catch((err) => this.log.error(`Gửi lại HĐĐT lỗi: ${String(err)}`))
      }, 30_000)
    }
  }
  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer)
  }

  // ───────────────────────── kết nối nhà cung cấp ─────────────────────────
  providers() {
    return PROVIDERS
  }

  private accDto(x: Record<string, unknown>): EInvoiceAccountDto {
    const cfg = (x.config ?? {}) as Record<string, unknown>
    return {
      id: x.id as string,
      name: x.name as string,
      provider: x.provider as string,
      providerName: PROVIDERS.find((p) => p.code === x.provider)?.name ?? (x.provider as string),
      taxCode: x.tax_code as string,
      templateCode: (x.template_code as string) ?? null,
      series: x.series as string,
      branchIds: (x.branch_ids as string[] | null) ?? null,
      autoIssue: x.auto_issue as boolean,
      status: x.status as 'ACTIVE' | 'INACTIVE',
      configKeys: Object.keys(cfg).filter((k) => cfg[k] !== '' && cfg[k] !== null),
    }
  }

  async accounts(): Promise<EInvoiceAccountDto[]> {
    const r = await this.pool.query(`SELECT * FROM einvoice_accounts ORDER BY status, name`)
    return r.rows.map((x) => this.accDto(x as Record<string, unknown>))
  }

  private validateAccount(b: EInvoiceAccountInput) {
    const p = PROVIDERS.find((x) => x.code === b.provider)
    if (!p) throw new DomainError('VALIDATION_FAILED', 'Nhà cung cấp không hợp lệ')
    if (!p.available && (b.status ?? 'ACTIVE') === 'ACTIVE')
      throw new DomainError(
        'VALIDATION_FAILED',
        `${p.name} chưa được tích hợp — lưu ở trạng thái ngừng dùng, sẽ bật khi có kết nối`,
      )
    if (!TAX_CODE_RE.test(b.taxCode.trim()))
      throw new DomainError('VALIDATION_FAILED', 'Mã số thuế người bán không đúng định dạng')
    // Ký hiệu hóa đơn (TT78): 1 số loại HĐ + C/K + 2 số năm + 1 chữ loại + 2 chữ tự đặt, vd 1C26TAA. Không bắt buộc với SANDBOX.
    if (
      b.provider !== 'SANDBOX' &&
      !/^[1-6][CK]\d{2}[TDLMNBGHX][A-Z]{2}$/.test(b.series.trim().toUpperCase())
    )
      throw new DomainError(
        'VALIDATION_FAILED',
        'Ký hiệu hóa đơn dạng 1C26TAA (theo Thông tư 78/2021/TT-BTC)',
      )
  }

  /**
   * Rà bảo mật 04/12/2026: ô bí mật của nhà cung cấp (mật khẩu…) lưu mã hóa AES-GCM (`enc:` + sealSecret, khóa SECRET_BOX_KEY)
   * — CSDL / bản sao lưu lộ ra cũng không đọc được. Giá trị cũ chưa mã hóa vẫn dùng được.
   */
  private sealConfig(provider: string, cfg: Record<string, unknown>): Record<string, unknown> {
    const secret = new Set(
      (PROVIDERS.find((p) => p.code === provider)?.fields ?? []).filter((f) => f.secret).map((f) => f.key),
    )
    return Object.fromEntries(
      Object.entries(cfg).map(([k, v]) => [
        k,
        secret.has(k) && typeof v === 'string' && v !== '' && !v.startsWith('enc:')
          ? 'enc:' + sealSecret(v)
          : v,
      ]),
    )
  }

  private openConfig(cfg: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(cfg).map(([k, v]) => [
        k,
        typeof v === 'string' && v.startsWith('enc:') ? openSecret(v.slice(4)) : v,
      ]),
    )
  }

  async createAccount(a: AuthContext, b: EInvoiceAccountInput): Promise<EInvoiceAccountDto> {
    this.validateAccount(b)
    const id = newId()
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `INSERT INTO einvoice_accounts(id, name, provider, tax_code, template_code, series, config, branch_ids, auto_issue,
           status, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)`,
        [
          id,
          b.name.trim(),
          b.provider,
          b.taxCode.trim(),
          b.templateCode?.trim() || null,
          b.series.trim().toUpperCase(),
          JSON.stringify(this.sealConfig(b.provider, b.config ?? {})),
          b.branchIds?.length ? b.branchIds : null,
          b.autoIssue ?? false,
          b.status ?? 'ACTIVE',
          a.userId,
        ],
      )
      await this.audit.write(tx, a, {
        module: 'accounting',
        action: 'CREATE',
        entityType: 'einvoice_account',
        entityId: id,
        entityCode: b.name,
        after: { ...b, config: Object.keys(b.config ?? {}) },
      })
    })
    return (await this.accounts()).find((x) => x.id === id)!
  }

  async updateAccount(a: AuthContext, id: string, b: EInvoiceAccountInput): Promise<EInvoiceAccountDto> {
    this.validateAccount(b)
    await withTx(this.pool, async (tx) => {
      const cur = (await tx.query(`SELECT * FROM einvoice_accounts WHERE id = $1 FOR UPDATE`, [id]))
        .rows[0] as Record<string, unknown> | undefined
      if (!cur) throw new DomainError('NOT_FOUND', 'Không tìm thấy kết nối')
      // Ô bỏ trống = giữ giá trị cũ (mật khẩu không trả ra nên giao diện không gửi lại).
      const cfg = { ...((cur.config ?? {}) as Record<string, unknown>) }
      for (const [k, v] of Object.entries(b.config ?? {})) if (v !== '') cfg[k] = v
      await tx.query(
        `UPDATE einvoice_accounts SET name = $2, provider = $3, tax_code = $4, template_code = $5, series = $6, config = $7,
           branch_ids = $8, auto_issue = $9, status = $10, updated_by = $11, updated_at = now() WHERE id = $1`,
        [
          id,
          b.name.trim(),
          b.provider,
          b.taxCode.trim(),
          b.templateCode?.trim() || null,
          b.series.trim().toUpperCase(),
          JSON.stringify(this.sealConfig(b.provider, cfg)),
          b.branchIds?.length ? b.branchIds : null,
          b.autoIssue ?? false,
          b.status ?? 'ACTIVE',
          a.userId,
        ],
      )
      await this.audit.write(tx, a, {
        module: 'accounting',
        action: 'UPDATE',
        entityType: 'einvoice_account',
        entityId: id,
        entityCode: b.name,
        before: this.accDto(cur),
        after: { ...b, config: Object.keys(b.config ?? {}) },
      })
    })
    return (await this.accounts()).find((x) => x.id === id)!
  }

  /** Kết nối đang dùng cho chi nhánh: chỉ định → riêng chi nhánh → dùng chung (branch_ids NULL). */
  private async accountFor(branchId: string, accountId?: string) {
    const r = await this.pool.query<Record<string, unknown>>(
      `SELECT * FROM einvoice_accounts WHERE status = 'ACTIVE' AND (branch_ids IS NULL OR $1 = ANY(branch_ids))
         AND ($2::uuid IS NULL OR id = $2)
       ORDER BY (branch_ids IS NULL), created_at LIMIT 1`,
      [branchId, accountId ?? null],
    )
    return r.rows[0]
  }

  // ───────────────────────── danh sách ─────────────────────────
  async invoices(q: {
    branchId: string
    from: string
    to: string
    status?: string
    q?: string
    cursor?: string
    limit?: number
  }) {
    const map: Record<string, string[]> = {
      NOT_ISSUED: ['NONE', 'DRAFT'],
      PROCESSING: ['PROCESSING'],
      ISSUED: ['ISSUED', 'SENT', 'ACCEPTED'],
      ERROR: ['ERROR', 'REJECTED'],
    }
    const page = await listInvoicesForEInvoice(this.pool, {
      branchId: q.branchId,
      from: q.from,
      to: q.to,
      eStatus: q.status ? map[q.status] : undefined,
      q: q.q,
      cursor: q.cursor,
      limit: Math.min(q.limit ?? 50, 200),
    })
    const ids = page.items.map((x) => x.invoiceId)
    const docs = ids.length
      ? (
          await this.pool.query<Record<string, unknown>>(
            `SELECT id, invoice_id, status, series, invoice_no, error_message FROM einvoice_documents
             WHERE invoice_id = ANY($1::uuid[])`,
            [ids],
          )
        ).rows
      : []
    const byInv = new Map(docs.map((d) => [d.invoice_id as string, d]))
    return {
      items: page.items.map((x) => {
        const d = byInv.get(x.invoiceId)
        return {
          ...x,
          documentId: (d?.id as string) ?? null,
          series: (d?.series as string) ?? null,
          invoiceNo: (d?.invoice_no as string) ?? null,
          errorMessage: (d?.error_message as string) ?? null,
        }
      }),
      nextCursor: page.nextCursor,
    }
  }

  private docDto(x: Record<string, unknown>, withPayload = false): EInvoiceDocDto {
    return {
      id: x.id as string,
      invoiceId: x.invoice_id as string,
      invoiceCode: x.invoice_code as string,
      accountId: x.account_id as string,
      accountName: x.account_name as string,
      provider: x.provider as string,
      status: x.status as 'PENDING' | 'ISSUED' | 'ERROR',
      buyer: x.buyer as EInvoiceBuyer,
      total: toD(x.total as string).toString(),
      vatTotal: toD(x.vat_total as string).toString(),
      templateCode: (x.template_code as string) ?? null,
      series: (x.series as string) ?? null,
      invoiceNo: (x.invoice_no as string) ?? null,
      lookupCode: (x.lookup_code as string) ?? null,
      issuedAt: x.issued_at ? (x.issued_at as Date).toISOString() : null,
      errorMessage: (x.error_message as string) ?? null,
      attempts: x.attempts as number,
      createdAt: (x.created_at as Date).toISOString(),
      ...(withPayload ? { payload: x.payload } : {}),
    }
  }

  async document(id: string, branchId?: string): Promise<EInvoiceDocDto> {
    const r = await this.pool.query<Record<string, unknown>>(
      `SELECT d.*, d.total::text, d.vat_total::text, i.code AS invoice_code, a.name AS account_name, a.provider
       FROM einvoice_documents d JOIN invoices i ON i.id = d.invoice_id JOIN einvoice_accounts a ON a.id = d.account_id
       WHERE d.id = $1 OR d.invoice_id = $1`,
      [id],
    )
    const x = r.rows[0]
    if (!x || (branchId && x.branch_id !== branchId))
      throw new DomainError('NOT_FOUND', 'Không tìm thấy hóa đơn điện tử')
    return this.docDto(x, true)
  }

  // ───────────────────────── phát hành ─────────────────────────
  /** Người dùng bấm "Phát hành": yêu cầu rồi gửi ngay (kết quả trả về luôn; lỗi mạng → việc nền gửi lại). */
  async issue(
    a: AuthContext,
    branchId: string,
    b: { invoiceIds: string[]; accountId?: string; buyer?: Partial<EInvoiceBuyer> },
  ): Promise<IssueOutcome[]> {
    if (b.buyer && b.invoiceIds.length !== 1)
      throw new DomainError('VALIDATION_FAILED', 'Sửa thông tin người mua chỉ khi phát hành từng hóa đơn')
    const acc = await this.accountFor(branchId, b.accountId)
    if (!acc)
      throw new DomainError(
        'VALIDATION_FAILED',
        'Chưa có kết nối hóa đơn điện tử đang dùng cho chi nhánh này — vào Thuế & Kế toán › Kết nối HĐĐT',
      )
    const out: IssueOutcome[] = []
    for (const invoiceId of b.invoiceIds) {
      const req = await this.request(a, branchId, invoiceId, acc, b.buyer)
      out.push(req.documentId && req.status === 'PENDING' ? await this.send(req.documentId) : req)
    }
    return out
  }

  private async autoIssue(invoiceId: string, branchId: string): Promise<void> {
    const acc = await this.accountFor(branchId)
    if (!acc?.auto_issue) return
    const req = await this.request(null, branchId, invoiceId, acc)
    if (req.documentId && req.status === 'PENDING') await this.send(req.documentId)
  }

  /** Bước 1: chuyển hóa đơn sang "đang phát hành" + chụp nội dung gửi (1 giao dịch). */
  private async request(
    a: Actor,
    branchId: string,
    invoiceId: string,
    acc: Record<string, unknown>,
    buyerOverride?: Partial<EInvoiceBuyer>,
  ): Promise<IssueOutcome> {
    const src = await readInvoiceForEInvoice(this.pool, invoiceId)
    const skip = (message: string): IssueOutcome => ({
      invoiceId,
      documentId: null,
      status: 'SKIPPED',
      message,
    })
    if (!src || src.branchId !== branchId) return skip('Không tìm thấy hóa đơn ở chi nhánh này')
    if (src.status !== 'COMPLETED') return skip(`Hóa đơn ${src.code} đã hủy / chưa hoàn thành`)
    if (!['NONE', 'DRAFT', 'ERROR'].includes(src.eInvoiceStatus))
      return skip(`Hóa đơn ${src.code} đã phát hành hoặc đang phát hành`)
    const buyer: EInvoiceBuyer = { ...src.buyer }
    for (const [k, v] of Object.entries(buyerOverride ?? {}))
      if (v !== undefined)
        (buyer as unknown as Record<string, string | null>)[k] = v?.trim() ? v.trim() : null
    if (buyer.taxCode && !TAX_CODE_RE.test(buyer.taxCode))
      return skip(`Mã số thuế người mua "${buyer.taxCode}" không đúng định dạng`)
    const seller = (
      await this.pool.query<{
        taxpayer_name: string | null
        address: string | null
        bname: string
        baddr: string | null
      }>(
        `SELECT t.taxpayer_name, t.address, b.name AS bname, b.address AS baddr FROM branches b
         LEFT JOIN tax_profiles t ON t.branch_id = b.id WHERE b.id = $1`,
        [branchId],
      )
    ).rows[0]
    const payload: EInvoicePayload = {
      invoiceCode: src.code,
      issueDate: src.txnTime,
      taxMode: src.taxMode,
      buyer,
      lines: src.lines,
      surchargeTotal: src.surchargeTotal,
      preTaxTotal: src.preTaxTotal,
      vatTotal: src.vatTotal,
      total: src.total,
      seller: {
        name: seller?.taxpayer_name ?? seller?.bname ?? null,
        taxCode: acc.tax_code as string,
        address: seller?.address ?? seller?.baddr ?? null,
      },
    }
    return withTx(this.pool, async (tx) => {
      const u = await tx.query(
        `UPDATE invoices SET e_invoice_status = 'PROCESSING', updated_at = now()
         WHERE id = $1 AND status = 'COMPLETED' AND e_invoice_status IN ('NONE','DRAFT','ERROR') RETURNING id`,
        [invoiceId],
      )
      if (!u.rowCount) return skip(`Hóa đơn ${src.code} vừa bị hủy / sửa hoặc đang phát hành`)
      const docId = (
        await tx.query<{ id: string }>(
          `INSERT INTO einvoice_documents(id, invoice_id, branch_id, account_id, status, buyer, payload, total, vat_total,
               template_code, series, attempts, next_attempt_at, claimed_until, error_message, requested_by)
             VALUES ($1,$2,$3,$4,'PENDING',$5,$6,$7,$8,$9,$10,0,now(),NULL,NULL,$11)
             ON CONFLICT (invoice_id) DO UPDATE SET account_id = EXCLUDED.account_id, status = 'PENDING',
               buyer = EXCLUDED.buyer, payload = EXCLUDED.payload, total = EXCLUDED.total, vat_total = EXCLUDED.vat_total,
               template_code = EXCLUDED.template_code, series = EXCLUDED.series, attempts = 0, next_attempt_at = now(),
               claimed_until = NULL, error_message = NULL, requested_by = EXCLUDED.requested_by, updated_at = now()
             RETURNING id`,
          [
            newId(),
            invoiceId,
            branchId,
            acc.id,
            JSON.stringify(buyer),
            JSON.stringify(payload),
            src.total,
            src.vatTotal,
            acc.template_code ?? null,
            acc.series,
            a?.userId ?? null,
          ],
        )
      ).rows[0]!.id
      await this.audit.write(tx, a, {
        module: 'accounting',
        action: 'CREATE',
        entityType: 'einvoice',
        entityId: docId,
        entityCode: src.code,
        after: { invoiceId, buyer, auto: a === null },
        branchId,
      })
      return { invoiceId, documentId: docId, status: 'PENDING' as const, message: null }
    })
  }

  /** Bước 2: gửi nhà cung cấp (ngoài giao dịch). Gọi từ API ngay sau yêu cầu và từ việc nền gửi lại. */
  async send(documentId: string): Promise<IssueOutcome> {
    const claim = await this.pool.query<Record<string, unknown>>(
      `UPDATE einvoice_documents SET claimed_until = now() + make_interval(secs => $2), attempts = attempts + 1,
         updated_at = now()
       WHERE id = $1 AND status = 'PENDING' AND (claimed_until IS NULL OR claimed_until < now())
       RETURNING id, invoice_id, account_id, payload, attempts`,
      [documentId, CLAIM_SECONDS],
    )
    const d = claim.rows[0]
    if (!d) {
      const cur = await this.document(documentId)
      return { invoiceId: cur.invoiceId, documentId, status: cur.status, message: cur.errorMessage }
    }
    const invoiceId = d.invoice_id as string
    const accRow = (await this.pool.query(`SELECT * FROM einvoice_accounts WHERE id = $1`, [d.account_id]))
      .rows[0] as Record<string, unknown> | undefined
    const provider = accRow ? providerFor(accRow.provider as string) : undefined
    if (!accRow || !provider || accRow.status !== 'ACTIVE')
      return this.fail(
        documentId,
        invoiceId,
        'Kết nối hóa đơn điện tử đã ngừng dùng / chưa tích hợp',
        false,
        1,
      )
    const account: EInvoiceAccountInfo = {
      id: accRow.id as string,
      provider: accRow.provider as string,
      taxCode: accRow.tax_code as string,
      templateCode: (accRow.template_code as string) ?? null,
      series: accRow.series as string,
      config: this.openConfig((accRow.config ?? {}) as Record<string, unknown>),
    }
    try {
      const res = await provider.issue(documentId, account, d.payload as EInvoicePayload)
      await withTx(this.pool, async (tx) => {
        let no = res.invoiceNo
        if (!no) {
          // Nhà cung cấp thử nghiệm không cấp số: đánh số tăng dần theo kết nối + ký hiệu (khóa tư vấn → không trùng).
          await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
            `einvoice-no:${account.id}:${account.series}`,
          ])
          const n = (
            await tx.query<{ n: string }>(
              `SELECT (COALESCE(MAX(invoice_no::bigint), 0) + 1)::text AS n FROM einvoice_documents
               WHERE account_id = $1 AND series = $2 AND invoice_no ~ '^[0-9]+$'`,
              [account.id, account.series],
            )
          ).rows[0]!.n
          no = n.padStart(8, '0')
        }
        await tx.query(
          `UPDATE einvoice_documents SET status = 'ISSUED', provider_ref = $2, invoice_no = $3, lookup_code = $4,
             issued_at = now(), error_message = NULL, claimed_until = NULL, updated_at = now() WHERE id = $1`,
          [documentId, res.providerRef, no, res.lookupCode],
        )
        await tx.query(
          `UPDATE invoices SET e_invoice_status = 'ISSUED', updated_at = now() WHERE id = $1 AND e_invoice_status = 'PROCESSING'`,
          [invoiceId],
        )
      })
      return { invoiceId, documentId, status: 'ISSUED', message: null }
    } catch (e) {
      const retryable = e instanceof ProviderError ? e.retryable : true
      const msg = e instanceof Error ? e.message : String(e)
      return this.fail(documentId, invoiceId, msg, retryable, d.attempts as number)
    }
  }

  private async fail(
    documentId: string,
    invoiceId: string,
    message: string,
    retryable: boolean,
    attempts: number,
  ): Promise<IssueOutcome> {
    if (retryable && attempts < MAX_ATTEMPTS) {
      // Gửi lại sau 1, 2, 4, 8 phút.
      await this.pool.query(
        `UPDATE einvoice_documents SET error_message = $2, claimed_until = NULL,
           next_attempt_at = now() + make_interval(mins => $3), updated_at = now() WHERE id = $1 AND status = 'PENDING'`,
        [documentId, message, 2 ** (attempts - 1)],
      )
      return { invoiceId, documentId, status: 'PENDING', message: `${message} — sẽ tự gửi lại` }
    }
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `UPDATE einvoice_documents SET status = 'ERROR', error_message = $2, claimed_until = NULL, updated_at = now()
         WHERE id = $1 AND status = 'PENDING'`,
        [documentId, message],
      )
      await tx.query(
        `UPDATE invoices SET e_invoice_status = 'ERROR', updated_at = now() WHERE id = $1 AND e_invoice_status = 'PROCESSING'`,
        [invoiceId],
      )
    })
    return { invoiceId, documentId, status: 'ERROR', message }
  }

  /** Việc nền: gửi lại các HĐĐT đến hạn. */
  async processDue(limit = 20): Promise<number> {
    const r = await this.pool.query<{ id: string }>(
      `SELECT id FROM einvoice_documents WHERE status = 'PENDING' AND next_attempt_at <= now()
         AND (claimed_until IS NULL OR claimed_until < now()) ORDER BY next_attempt_at LIMIT $1`,
      [limit],
    )
    for (const x of r.rows) await this.send(x.id)
    return r.rows.length
  }

  /** Phát hành lại hóa đơn lỗi (sau khi sửa thông tin người mua / kết nối). */
  async retry(a: AuthContext, branchId: string, documentId: string, buyer?: Partial<EInvoiceBuyer>) {
    const d = await this.document(documentId, branchId)
    if (d.status !== 'ERROR')
      throw new DomainError('DOC_STATUS_INVALID', 'Chỉ phát hành lại hóa đơn điện tử bị lỗi')
    return (await this.issue(a, branchId, { invoiceIds: [d.invoiceId], accountId: d.accountId, buyer }))[0]!
  }

  /**
   * Bỏ HĐĐT THỬ NGHIỆM (nhà cung cấp SANDBOX): trả hóa đơn về "chưa phát hành" → hủy / sửa được lại. HĐĐT thật không bỏ được ở đây
   * (cần lập hóa đơn điều chỉnh / thay thế ở nhà cung cấp — chưa làm).
   */
  async voidSandbox(a: AuthContext, branchId: string, documentId: string): Promise<void> {
    const d = await this.document(documentId, branchId)
    if (d.provider !== 'SANDBOX')
      throw new DomainError('DOC_STATUS_INVALID', 'Chỉ bỏ được hóa đơn điện tử thử nghiệm')
    await withTx(this.pool, async (tx) => {
      const r = await tx.query(
        `DELETE FROM einvoice_documents WHERE id = $1 AND status <> 'PENDING' RETURNING id`,
        [d.id],
      )
      if (!r.rowCount) throw new DomainError('EINVOICE_PROCESSING', 'Hóa đơn điện tử đang gửi — thử lại sau')
      await tx.query(
        `UPDATE invoices SET e_invoice_status = 'NONE', updated_at = now() WHERE id = $1 AND e_invoice_status IN ('ISSUED','ERROR')`,
        [d.invoiceId],
      )
      await this.audit.write(tx, a, {
        module: 'accounting',
        action: 'DELETE',
        entityType: 'einvoice',
        entityId: d.id,
        entityCode: d.invoiceCode,
        before: { status: d.status, series: d.series, invoiceNo: d.invoiceNo },
        branchId,
      })
    })
  }
}
