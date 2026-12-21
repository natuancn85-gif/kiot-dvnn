import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { dropPhoneIfHidden, maskPage, maskPartner } from './phone-mask'
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'
import { DomainError } from '@kiot/contracts'
import { PartnerQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import {
  type AuthContext,
  BranchScope,
  CurrentAuth,
  IsDecimalString,
  IsUuidList,
  IsUuidStr,
  PermissionService,
  RequirePermission,
  UuidPipe,
  Trim,
} from '../platform'
import { CONDITION_FIELDS, CONDITION_OPS, CustomerGroupsService } from './customer-groups.service'
import { CustomerQuery } from './customer.query'
import { CustomersService } from './customers.service'

class CustomerBody {
  @ApiPropertyOptional({ description: 'Để trống = tự sinh KH000001' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9._-]{1,40}$/)
  code?: string
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @Matches(/^[0-9+ .-]{8,20}$/) phone?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(/^[0-9+ .-]{8,20}$/)
  subPhone?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsEmail() email?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, example: '1990-05-20' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  birthDate?: string | null
  @ApiPropertyOptional({ enum: ['MALE', 'FEMALE', 'OTHER'], nullable: true })
  @IsOptional()
  @IsIn(['MALE', 'FEMALE', 'OTHER'])
  gender?: 'MALE' | 'FEMALE' | 'OTHER' | null
  @ApiPropertyOptional({ enum: ['PERSON', 'ORGANIZATION'] })
  @IsOptional()
  @IsIn(['PERSON', 'ORGANIZATION'])
  type?: 'PERSON' | 'ORGANIZATION'
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  organization?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(20) taxCode?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(20) idNumber?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(20) passport?:
    string | null
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'KV-044: trang / tên Facebook của khách',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  facebook?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) address?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(200) area?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(200) ward?:
    string | null
  @ApiPropertyOptional({
    description:
      'Thông tin xuất HĐĐT (GĐ2): buyerName, unitName, address, email, phone, budgetCode, bankName, bankAccount',
  })
  @IsOptional()
  @IsObject()
  einvoiceInfo?: Record<string, string> | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Người phụ trách' })
  @IsOptional()
  @IsUuidStr()
  ownerUserId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Hạn mức nợ (VNĐ)' })
  @IsOptional()
  @IsDecimalString({ maxScale: 0 })
  debtLimit?: string | null
  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Số ngày nợ tối đa' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  debtDaysLimit?: number | null
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  groupIds?: string[]
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(2000) note?:
    string | null
}
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const SIGNED_MONEY = { maxScale: 2, allowNegative: true }
class CustomerListQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional({ description: 'Nhóm khách — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  groupId?: string
  @ApiPropertyOptional({ description: 'Người phụ trách — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  ownerUserId?: string
  @ApiPropertyOptional({ description: 'Người tạo — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  createdBy?: string
  @ApiPropertyOptional({ example: '2026-11-01', description: 'Ngày giao dịch (mua) cuối từ' })
  @IsOptional()
  @Matches(DATE_RE)
  lastFrom?: string
  @ApiPropertyOptional({ example: '2026-11-30', description: 'Ngày giao dịch (mua) cuối đến' })
  @IsOptional()
  @Matches(DATE_RE)
  lastTo?: string
  @ApiPropertyOptional({ description: 'Số ngày nợ từ (tính từ khoản nợ cũ nhất chưa trả)' })
  @IsOptional()
  @Matches(/^\d{1,5}$/)
  debtDaysFrom?: string
  @ApiPropertyOptional({ description: 'Số ngày nợ tới' })
  @IsOptional()
  @Matches(/^\d{1,5}$/)
  debtDaysTo?: string
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'ALL'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE', 'ALL'])
  status?: string
  @ApiPropertyOptional({ description: 'id chi nhánh hoặc ALL (cần quyền partners.other_branch.view)' })
  @IsOptional()
  @Matches(/^(ALL|[0-9a-fA-F-]{36})$/)
  branchId?: string
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) withDebt?: string
  @ApiPropertyOptional({
    enum: ['created', 'code', 'name'],
    description: 'Mặc định: mới tạo lên đầu (vòng 6)',
  })
  @IsOptional()
  @IsIn(['created', 'code', 'name'])
  sort?: 'created' | 'code' | 'name'
  @ApiPropertyOptional({ example: '2026-11-01' }) @IsOptional() @Matches(DATE_RE) createdFrom?: string
  @ApiPropertyOptional({ example: '2026-11-30' }) @IsOptional() @Matches(DATE_RE) createdTo?: string
  @ApiPropertyOptional({ description: 'Tháng sinh 1–12' })
  @IsOptional()
  @Matches(/^(1[0-2]|[1-9])$/)
  birthMonth?: string
  @ApiPropertyOptional({ enum: ['MALE', 'FEMALE', 'OTHER'] })
  @IsOptional()
  @IsIn(['MALE', 'FEMALE', 'OTHER'])
  gender?: string
  @ApiPropertyOptional({ enum: ['PERSON', 'ORGANIZATION'] })
  @IsOptional()
  @IsIn(['PERSON', 'ORGANIZATION'])
  type?: string
  @ApiPropertyOptional({ description: 'Nợ hiện tại từ' })
  @IsOptional()
  @IsDecimalString(SIGNED_MONEY)
  debtFrom?: string
  @ApiPropertyOptional({ description: 'Nợ hiện tại tới' })
  @IsOptional()
  @IsDecimalString(SIGNED_MONEY)
  debtTo?: string
  @ApiPropertyOptional({ description: 'Tổng bán trừ trả hàng từ' })
  @IsOptional()
  @IsDecimalString(SIGNED_MONEY)
  netFrom?: string
  @ApiPropertyOptional({ description: 'Tổng bán trừ trả hàng tới' })
  @IsOptional()
  @IsDecimalString(SIGNED_MONEY)
  netTo?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class SaleSearchQuery {
  @ApiProperty() @IsString() q!: string
}
class LedgerQuery {
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d+$/) cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class AgingQuery {
  @ApiProperty({ enum: ['CUSTOMER', 'SUPPLIER'] }) @IsIn(['CUSTOMER', 'SUPPLIER']) partnerType!:
    'CUSTOMER' | 'SUPPLIER'
  @ApiPropertyOptional({ description: 'id chi nhánh hoặc ALL' })
  @IsOptional()
  @Matches(/^(ALL|[0-9a-fA-F-]{36})$/)
  branchId?: string
  @ApiPropertyOptional({ example: '2026-11-30' }) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) asOf?: string
}
class ConditionDto {
  @ApiProperty({ enum: CONDITION_FIELDS })
  @IsIn([...CONDITION_FIELDS])
  field!: (typeof CONDITION_FIELDS)[number]
  @ApiProperty({ enum: CONDITION_OPS }) @IsIn([...CONDITION_OPS]) op!: (typeof CONDITION_OPS)[number]
  @ApiProperty() @IsString() value!: string
}
class GroupBody {
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDecimalString({ maxScale: 0 })
  discount?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDecimalString({ maxScale: 4 })
  discountRatio?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() ownerUserId?:
    string | null
  @ApiPropertyOptional() @IsOptional() @IsBoolean() autoUpdate?: boolean
  @ApiPropertyOptional({ type: [ConditionDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConditionDto)
  conditions?: ConditionDto[]
  @ApiPropertyOptional({ type: [String], nullable: true })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  branchScope?: string[] | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiPropertyOptional({ description: 'Thêm ngay khách hiện có đủ điều kiện' })
  @IsOptional()
  @IsBoolean()
  applyNow?: boolean
}
class PreviewBody {
  @ApiProperty({ type: [ConditionDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConditionDto)
  conditions!: ConditionDto[]
  @ApiPropertyOptional({ type: [String], nullable: true })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  branchScope?: string[] | null
}
class MembersBody {
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsUuidStr({ each: true }) add?: string[]
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  remove?: string[]
}
class MembersQuery {
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) removed?: string
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

@ApiTags('partners/customers')
@ApiBearerAuth()
@Controller('api/v1/partners')
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly groups: CustomerGroupsService,
    private readonly perms: PermissionService,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  /** Chi nhánh được xem: chi nhánh đang làm; chi nhánh khác / ALL cần quyền "xem đối tác chi nhánh khác" (06 nghiệm thu 3). */
  private async branches(
    a: AuthContext,
    branchId?: string,
    key: string = 'partners.customer.view',
  ): Promise<string[]> {
    if (!branchId || branchId === a.branchId) return [a.branchId!]
    if (!a.isOwner && !a.permissions.has('partners.other_branch.view'))
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không xem được khách chi nhánh khác')
    if (a.isOwner) {
      const all = (await this.pool.query<{ id: string }>(`SELECT id FROM branches`)).rows.map((x) => x.id)
      if (branchId === 'ALL') return all
      if (!all.includes(branchId)) throw new DomainError('NOT_FOUND', 'Không tìm thấy chi nhánh')
      return [branchId]
    }
    // CR-058 (P1): chi nhánh khác chỉ xem được khi có CHÍNH quyền này ở chi nhánh đó (không chỉ là "có làm ở đó").
    const r = await this.pool.query<{ id: string }>(
      `SELECT DISTINCT branch_id AS id FROM user_branch_roles WHERE user_id = $1`,
      [a.userId],
    )
    const mine: string[] = []
    for (const { id } of r.rows) {
      const perms =
        id === a.branchId
          ? a.permissions
          : (await this.perms.branchAccess(this.pool, a.userId, id, false)).permissions
      if (perms.has(key)) mine.push(id)
    }
    if (branchId === 'ALL') return mine.length ? mine : [a.branchId!]
    if (!mine.includes(branchId))
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không có quyền xem khách ở chi nhánh này')
    return [branchId]
  }
  private async own(a: AuthContext, id: string, write = false) {
    const c = await this.customers.get(id)
    if (c.deleted && write) throw new DomainError('NOT_FOUND', 'Khách hàng đã bị xóa')
    if (write && c.branchId !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Chỉ sửa khách của chi nhánh đang làm việc (QĐ-09)')
    if (c.branchId !== a.branchId) await this.branches(a, c.branchId)
    await this.customers.assertVisible(a, c)
    return c
  }

  // ───────────── Khách hàng ─────────────
  @Get('customers')
  @RequirePermission('partners.customer.view')
  async list(@CurrentAuth() a: AuthContext, @Query() q: CustomerListQuery) {
    const r = await this.customers.list(a, await this.branches(a, q.branchId), {
      ...q,
      withDebt: q.withDebt === 'true',
    })
    return maskPage(a, 'customer', r)
  }

  /** Tìm khách cho màn hình bán / thu nợ: CHỈ chi nhánh đang làm việc (06 nghiệm thu 2). */
  @Get('customers/search-for-sale')
  @RequirePermission('sales.invoice.create')
  async searchForSale(@CurrentAuth() a: AuthContext, @Query() q: SaleSearchQuery) {
    const items = await CustomerQuery.searchForSale(this.pool, a.branchId!, q.q)
    return maskPage(a, 'customer', { items, nextCursor: null })
  }

  @Get('customers/export')
  @RequirePermission('partners.customer.export')
  async export(@CurrentAuth() a: AuthContext, @Query() q: CustomerListQuery) {
    return new StreamableFile(
      await this.customers.export(a, await this.branches(a, q.branchId), {
        ...q,
        withDebt: q.withDebt === 'true',
      }),
      { type: XLSX, disposition: 'attachment; filename="khach-hang.xlsx"' },
    )
  }

  @Post('customers/import')
  @RequirePermission('partners.customer.import')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  importFile(@CurrentAuth() a: AuthContext, @UploadedFile() file: { buffer: Buffer } | undefined) {
    if (!file) throw new DomainError('VALIDATION_FAILED', 'Chưa chọn file')
    return this.customers.import(a, a.branchId!, file.buffer)
  }

  @Get('customers/:id')
  @RequirePermission('partners.customer.view')
  async get(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return maskPartner(a, 'customer', await this.own(a, id))
  }

  @Post('customers')
  @RequirePermission('partners.customer.create')
  async create(@CurrentAuth() a: AuthContext, @Body() b: CustomerBody) {
    const id = await withTx(this.pool, (tx) => this.customers.create(tx, a, a.branchId!, b))
    return maskPartner(a, 'customer', await this.customers.get(id))
  }

  @Put('customers/:id')
  @RequirePermission('partners.customer.update')
  async update(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: CustomerBody) {
    await this.own(a, id, true)
    await withTx(this.pool, (tx) => this.customers.update(tx, a, id, dropPhoneIfHidden(a, 'customer', b)))
    return maskPartner(a, 'customer', await this.customers.get(id))
  }

  @Post('customers/:id/deactivate')
  @RequirePermission('partners.customer.update')
  @HttpCode(200)
  async deactivate(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.own(a, id, true)
    await withTx(this.pool, (tx) => this.customers.setStatus(tx, a, id, 'INACTIVE'))
    return this.customers.get(id)
  }

  @Post('customers/:id/activate')
  @RequirePermission('partners.customer.update')
  @HttpCode(200)
  async activate(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.own(a, id, true)
    await withTx(this.pool, (tx) => this.customers.setStatus(tx, a, id, 'ACTIVE'))
    return this.customers.get(id)
  }

  @Delete('customers/:id')
  @RequirePermission('partners.customer.delete')
  @HttpCode(204)
  async remove(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.own(a, id, true)
    await withTx(this.pool, (tx) => this.customers.remove(tx, a, id))
  }

  /** Nợ cần thu: số dư + chứng từ còn nợ (tuổi theo từng chứng từ) + khoản có chưa phân bổ. */
  @Get('customers/:id/debt')
  @RequirePermission('partners.customer.debt.view')
  async debt(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const c = await this.own(a, id)
    const open = await PartnerQuery.openDocuments(this.pool, { type: 'CUSTOMER', partnerId: id })
    const now = Date.now()
    return {
      debt: c.debt,
      unallocatedCredit: c.unallocatedCredit,
      debtLimit: c.debtLimit,
      debtDaysLimit: c.debtDaysLimit,
      openDocuments: open.map((d) => ({
        docType: d.docType,
        docId: d.docId,
        code: d.code,
        txnTime: d.txnTime.toISOString(),
        side: d.side,
        original: d.original.toString(),
        remaining: d.remaining.toString(),
        ageDays: Math.trunc((now - d.txnTime.getTime()) / 86_400_000),
      })),
    }
  }

  /** Sổ công nợ của khách (bán, trả, thu nợ, điều chỉnh, hủy…), mới nhất trước. */
  @Get('customers/:id/history')
  @RequirePermission('partners.customer.debt.view')
  async history(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Query() q: LedgerQuery) {
    await this.own(a, id)
    const page = await PartnerQuery.ledger(this.pool, {
      type: 'CUSTOMER',
      partnerId: id,
      cursor: q.cursor,
      limit: q.limit ? Number.parseInt(q.limit, 10) : undefined,
    })
    return {
      items: page.items.map((x) => ({
        id: x.id,
        txnTime: x.txnTime.toISOString(),
        docType: x.docType,
        docId: x.docId,
        docCode: x.docCode,
        amountChange: x.amountChange.toString(),
        balanceAfter: x.balanceAfter.toString(),
        isReversal: x.isReversal,
      })),
      nextCursor: page.nextCursor,
    }
  }

  /** Gói 3: lịch sử điểm (tích / đổi / trừ khi trả / đảo khi hủy), mới nhất trước. */
  @Get('customers/:id/points')
  @RequirePermission('partners.customer.view', 'partners.points.view')
  async points(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Query() q: LedgerQuery) {
    await this.own(a, id)
    const page = await PartnerQuery.points(this.pool, {
      customerId: id,
      cursor: q.cursor,
      limit: q.limit ? Number.parseInt(q.limit, 10) : undefined,
    })
    return {
      items: page.items.map((x) => ({
        id: x.id,
        txnTime: x.txnTime.toISOString(),
        docType: x.docType,
        docId: x.docId,
        docCode: x.docCode,
        pointsChange: x.pointsChange.toString(),
        balanceAfter: x.balanceAfter.toString(),
        reason: x.reason,
        isReversal: x.isReversal,
      })),
      nextCursor: page.nextCursor,
    }
  }

  /** Phân tích (GĐ1: chỉ số tích lũy; phân tích chi tiết theo hóa đơn ở báo cáo — S17). */
  @Get('customers/:id/analysis')
  @RequirePermission('partners.customer.debt.view')
  async analysis(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const c = await this.own(a, id)
    return {
      totalInvoiced: c.totalInvoiced,
      totalNet: c.totalNet,
      invoiceCount: c.invoiceCount,
      lastPurchaseAt: c.lastPurchaseAt,
      points: c.points,
      totalPoints: c.totalPoints,
    }
  }

  /** Tuổi nợ theo từng chứng từ (06 nghiệm thu 8) — khách hoặc NCC, 1 chi nhánh hoặc ALL. */
  @Get('debt-aging')
  @BranchScope()
  async aging(@CurrentAuth() a: AuthContext, @Query() q: AgingQuery) {
    // CR-050: Báo cáo khách hàng · Công nợ / Báo cáo nhà cung cấp · Công nợ là 2 ô quyền riêng.
    const key = q.partnerType === 'CUSTOMER' ? 'report.customer.debt' : 'report.supplier.debt'
    if (!a.isOwner && !a.permissions.has(key))
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền xem báo cáo công nợ này', {
        missing: [key],
      })
    const branchIds = await this.branches(a, q.branchId, key)
    const asOf = q.asOf ? new Date(`${q.asOf}T23:59:59+07:00`) : new Date()
    const rows = await PartnerQuery.aging(this.pool, { type: q.partnerType, branchIds, asOf })
    const table = q.partnerType === 'CUSTOMER' ? 'customers' : 'suppliers'
    const names = new Map(
      (
        await this.pool.query<{ id: string; code: string; name: string }>(
          `SELECT id, code, name FROM ${table} WHERE id = ANY($1::uuid[])`,
          [rows.map((r) => r.partnerId)],
        )
      ).rows.map((x) => [x.id, x]),
    )
    return {
      asOf: asOf.toISOString(),
      items: rows.map((r) => ({
        partnerId: r.partnerId,
        code: names.get(r.partnerId)?.code ?? '',
        name: names.get(r.partnerId)?.name ?? '',
        d0_30: r.d0_30.toString(),
        d31_60: r.d31_60.toString(),
        d61_90: r.d61_90.toString(),
        d90p: r.d90p.toString(),
        unallocatedCredit: r.unallocatedCredit.toString(),
        total: r.d0_30.plus(r.d31_60).plus(r.d61_90).plus(r.d90p).minus(r.unallocatedCredit).toString(),
      })),
    }
  }

  // ───────────── Nhóm khách ─────────────
  @Get('customer-groups')
  @RequirePermission('partners.customer.view')
  async listGroups(@CurrentAuth() a: AuthContext) {
    return { items: await this.groups.list(a.branchId!), nextCursor: null }
  }

  @Post('customer-groups/preview')
  @RequirePermission('partners.customer_group.create')
  @HttpCode(200)
  async preview(@Body() b: PreviewBody) {
    return { count: await this.groups.previewCount(b.conditions, b.branchScope) }
  }

  @Get('customer-groups/:id')
  @RequirePermission('partners.customer.view')
  getGroup(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.groups.getAt(a, id)
  }

  @Post('customer-groups')
  @RequirePermission('partners.customer_group.create')
  async createGroup(@CurrentAuth() a: AuthContext, @Body() b: GroupBody) {
    return this.groups.get(await this.groups.create(a, b))
  }

  @Put('customer-groups/:id')
  @RequirePermission('partners.customer_group.update')
  async updateGroup(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: GroupBody) {
    await this.groups.update(a, id, b)
    return this.groups.get(id)
  }

  @Delete('customer-groups/:id')
  @RequirePermission('partners.customer_group.delete')
  @HttpCode(204)
  async removeGroup(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.groups.remove(a, id)
  }

  @Get('customer-groups/:id/members')
  @RequirePermission('partners.customer.view')
  async members(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Query() q: MembersQuery) {
    await this.groups.getAt(a, id)
    return {
      items: await this.groups.members(id, { branchId: a.branchId!, removed: q.removed === 'true' }),
      nextCursor: null,
    }
  }

  @Post('customer-groups/:id/members')
  @RequirePermission('partners.customer_group.update')
  @HttpCode(200)
  async setMembers(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: MembersBody) {
    await this.groups.setMembers(a, id, b.add ?? [], b.remove ?? [])
    return this.groups.get(id)
  }

  /** Cập nhật thành viên theo điều kiện ngay (ngoài job hằng đêm). */
  @Post('customer-groups/:id/recompute')
  @RequirePermission('partners.customer_group.update')
  @HttpCode(200)
  async recompute(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.groups.getAt(a, id)
    return this.groups.recomputeGroup(id)
  }
}
