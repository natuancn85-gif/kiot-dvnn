import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator'
import { DomainError } from '@kiot/contracts'
import { businessDate } from '@kiot/domain-core'
import { CashQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbPool } from '../../db.provider'
import {
  ApiIdempotency,
  BranchScope,
  type AuthContext,
  CurrentAuth,
  IdempotencyKey,
  IsDecimalString,
  IsInList,
  IsUuidList,
  IsUuidStr,
  PermissionService,
  isUuid,
  RequirePermission,
  UuidPipe,
  assertOwnBackDoc,
} from '../platform'
import { BranchTransfersService } from './branch-transfers.service'
import { CashDocsService } from './cash-docs.service'
import { FundsService } from './funds.service'

const MONEY = { maxScale: 0 }
class AllocationDto {
  @ApiProperty() @IsString() @IsNotEmpty() docType!: string
  @ApiProperty() @IsUuidStr() docId!: string
  @ApiProperty({ example: '1000000' }) @IsDecimalString(MONEY) amount!: string
}
class CashDocDtoIn {
  @ApiProperty({ enum: ['PT', 'PC'] }) @IsIn(['PT', 'PC']) docType!: 'PT' | 'PC'
  @ApiProperty() @IsUuidStr() fundId!: string
  @ApiProperty() @IsUuidStr() voucherTypeId!: string
  @ApiPropertyOptional({ enum: ['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'] })
  @IsOptional()
  @IsIn(['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'])
  method?: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'WALLET' | 'QR'
  @ApiProperty({ example: '2500000' }) @IsDecimalString(MONEY) amount!: string
  @ApiPropertyOptional({ enum: ['CUSTOMER', 'SUPPLIER', 'USER', 'DELIVERY', 'OTHER'], nullable: true })
  @IsOptional()
  @IsIn(['CUSTOMER', 'SUPPLIER', 'USER', 'DELIVERY', 'OTHER'])
  partnerType?: 'CUSTOMER' | 'SUPPLIER' | 'USER' | 'DELIVERY' | 'OTHER' | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() partnerId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  payerPayeeName?: string | null
  @ApiPropertyOptional({ description: 'Hạch toán vào kết quả kinh doanh' })
  @IsOptional()
  @IsBoolean()
  businessResult?: boolean
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiPropertyOptional({
    enum: ['NONE', 'AUTO_OLDEST', 'MANUAL'],
    description: 'Thanh toán công nợ: tự phân bổ cũ trước / chọn từng phiếu',
  })
  @IsOptional()
  @IsIn(['NONE', 'AUTO_OLDEST', 'MANUAL'])
  allocationMode?: 'NONE' | 'AUTO_OLDEST' | 'MANUAL'
  @ApiPropertyOptional({ type: [AllocationDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations?: AllocationDto[]
}
class CancelDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason!: string
}
class TransferDto {
  @ApiProperty() @IsUuidStr() fromFundId!: string
  @ApiProperty() @IsUuidStr() toFundId!: string
  @ApiProperty() @IsDecimalString(MONEY) amount!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class PartnerAmountDto {
  @ApiProperty({ enum: ['CUSTOMER', 'SUPPLIER'] }) @IsIn(['CUSTOMER', 'SUPPLIER']) partnerType!:
    'CUSTOMER' | 'SUPPLIER'
  @ApiProperty() @IsUuidStr() partnerId!: string
  @ApiProperty() @IsDecimalString(MONEY) amount!: string
}
class DiscountDto extends PartnerAmountDto {
  @ApiPropertyOptional({ enum: ['NONE', 'AUTO_OLDEST', 'MANUAL'] })
  @IsOptional()
  @IsIn(['NONE', 'AUTO_OLDEST', 'MANUAL'])
  allocationMode?: 'NONE' | 'AUTO_OLDEST' | 'MANUAL'
  @ApiPropertyOptional({ type: [AllocationDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations?: AllocationDto[]
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class AdjustDto {
  @ApiProperty({ enum: ['CUSTOMER', 'SUPPLIER'] }) @IsIn(['CUSTOMER', 'SUPPLIER']) partnerType!:
    'CUSTOMER' | 'SUPPLIER'
  @ApiProperty() @IsUuidStr() partnerId!: string
  @ApiProperty({ description: 'Giá trị nợ sau điều chỉnh (âm = đối tác đang có tiền dư)' })
  @IsDecimalString({ maxScale: 0, allowNegative: true })
  newDebt!: string
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2023-05-20',
    description:
      'Nợ từ ngày (CR-033): ngày phát sinh gốc của khoản nợ nhập đầu kỳ — tính "số ngày nợ"; ngày phiếu giữ nguyên',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Nợ từ ngày dạng YYYY-MM-DD' })
  debtSince?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class FundDtoIn {
  @ApiProperty({ enum: ['BANK', 'WALLET'] }) @IsIn(['BANK', 'WALLET']) type!: 'BANK' | 'WALLET'
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(200) bankName?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  accountNumber?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  accountName?: string | null
  @ApiProperty({ type: [String] }) @IsArray() @IsUuidStr({ each: true }) branchIds!: string[]
  @ApiPropertyOptional({
    description: 'Phạm vi "Toàn hệ thống" (CR-041): mọi chi nhánh, kể cả chi nhánh tạo sau',
  })
  @IsOptional()
  @IsBoolean()
  allBranches?: boolean
  @ApiPropertyOptional({
    description: 'Phân quyền tài khoản (CR-041): chỉ người trong userIds (và chủ cửa hàng) thấy / dùng',
  })
  @IsOptional()
  @IsBoolean()
  restrictUsers?: boolean
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  userIds?: string[]
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
}
class FundUpdateDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(200) bankName?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  accountNumber?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  accountName?: string | null
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  branchIds?: string[]
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
  @ApiPropertyOptional({
    description: 'Phạm vi "Toàn hệ thống" (CR-041): mọi chi nhánh, kể cả chi nhánh tạo sau',
  })
  @IsOptional()
  @IsBoolean()
  allBranches?: boolean
  @ApiPropertyOptional({
    description: 'Phân quyền tài khoản (CR-041): chỉ người trong userIds (và chủ cửa hàng) thấy / dùng',
  })
  @IsOptional()
  @IsBoolean()
  restrictUsers?: boolean
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  userIds?: string[]
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
}
class BranchTransferDtoIn {
  @ApiProperty({ description: 'Quỹ gửi (tiền mặt / tài khoản dùng ở chi nhánh đang làm)' })
  @IsUuidStr()
  fromFundId!: string
  @ApiProperty({ description: 'Chi nhánh nhận — tiền vào tiền mặt chi nhánh này khi bấm Nhận' })
  @IsUuidStr()
  toBranchId!: string
  @ApiProperty({ example: '5000000' }) @IsDecimalString(MONEY) amount!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class BranchTransferQuery {
  @ApiPropertyOptional({
    enum: ['IN', 'OUT'],
    description: 'IN = chuyển đến, OUT = chuyển đi; trống = cả hai',
  })
  @IsOptional()
  @IsIn(['IN', 'OUT'])
  direction?: 'IN' | 'OUT'
  @ApiPropertyOptional({ description: 'SENT / RECEIVED / CANCELLED — 1 hoặc nhiều, cách dấu phẩy' })
  @IsOptional()
  @IsInList(['SENT', 'RECEIVED', 'CANCELLED'])
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional({ description: 'Chi nhánh: trống = đang làm, `all`, hoặc id cách dấu phẩy' })
  @IsOptional()
  @IsString()
  branchIds?: string
}
class TypeDtoIn {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
  @ApiProperty({ enum: ['IN', 'OUT'] }) @IsIn(['IN', 'OUT']) direction!: 'IN' | 'OUT'
  @ApiPropertyOptional() @IsOptional() @IsBoolean() defaultBusinessResult?: boolean
}
class TypeUpdateDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100) name?: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() defaultBusinessResult?: boolean
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
}
const DATE = /^\d{4}-\d{2}-\d{2}$/
class VoucherQuery {
  @ApiPropertyOptional({ description: 'id quỹ, cách nhau dấu phẩy; trống = mọi quỹ của chi nhánh' })
  @IsOptional()
  @IsString()
  fundIds?: string
  @ApiPropertyOptional({ description: '1 quỹ (như fundIds có 1 phần tử)' })
  @IsOptional()
  @IsUuidStr()
  fundId?: string
  @ApiPropertyOptional({ example: '2026-11-01' }) @IsOptional() @Matches(DATE) from?: string
  @ApiPropertyOptional({ example: '2026-11-30' }) @IsOptional() @Matches(DATE) to?: string
  @ApiPropertyOptional({ enum: ['IN', 'OUT'] }) @IsOptional() @IsIn(['IN', 'OUT']) direction?: 'IN' | 'OUT'
  @ApiPropertyOptional({ description: 'Loại thu chi — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  typeId?: string
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional({ enum: ['COMPLETED', 'CANCELLED'], description: 'Vòng 6' })
  @IsOptional()
  @IsIn(['COMPLETED', 'CANCELLED'])
  status?: 'COMPLETED' | 'CANCELLED'
  @ApiPropertyOptional({ enum: ['true', 'false'], description: 'Hạch toán kết quả kinh doanh (vòng 6)' })
  @IsOptional()
  @IsIn(['true', 'false'])
  businessResult?: string
  @ApiPropertyOptional({ description: 'Người tạo (vòng 6) — 1 hoặc nhiều' })
  @IsOptional()
  @IsUuidList()
  createdBy?: string
  @ApiPropertyOptional({
    enum: ['CUSTOMER', 'SUPPLIER', 'DELIVERY', 'USER', 'OTHER'],
    description: 'Đối tượng nộp / nhận (vòng 6) — 1 hoặc nhiều, cách dấu phẩy',
  })
  @IsOptional()
  @IsInList(['CUSTOMER', 'SUPPLIER', 'DELIVERY', 'USER', 'OTHER'])
  partnerType?: string
  @ApiPropertyOptional({ description: 'Chủ cửa hàng: xem chi nhánh khác' })
  @IsOptional()
  @IsUuidStr()
  branchId?: string
  @ApiPropertyOptional({
    description:
      'CR-041: lọc nhiều chi nhánh — `all` hoặc id cách dấu phẩy (xét quyền xem sổ quỹ từng chi nhánh)',
  })
  @IsOptional()
  @IsString()
  branchIds?: string
  @ApiPropertyOptional({
    enum: ['CASH', 'BANK', 'WALLET'],
    description: 'CR-041: loại quỹ (Tiền mặt / Ngân hàng / Ví)',
  })
  @IsOptional()
  @IsIn(['CASH', 'BANK', 'WALLET'])
  fundType?: 'CASH' | 'BANK' | 'WALLET'
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d+$/) cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class FundListQuery {
  @ApiPropertyOptional({
    description: 'CR-041: quỹ dùng ở các chi nhánh này (`all` / id cách dấu phẩy); trống = đang làm',
  })
  @IsOptional()
  @IsString()
  branchIds?: string
}
class TypeQuery {
  @ApiPropertyOptional({ enum: ['IN', 'OUT'] }) @IsOptional() @IsIn(['IN', 'OUT']) direction?: 'IN' | 'OUT'
}

@ApiTags('cashbook')
@ApiBearerAuth()
@Controller('api/v1/cashbook')
export class CashbookController {
  constructor(
    private readonly funds: FundsService,
    private readonly docs: CashDocsService,
    private readonly perms: PermissionService,
    private readonly transfers: BranchTransfersService,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  // ───────────── Quỹ ─────────────
  @Get('funds')
  @RequirePermission('cashbook.fund.view')
  async listFunds(@CurrentAuth() a: AuthContext, @Query() q: FundListQuery) {
    const branchIds = q.branchIds ? await this.branchScope(a, q.branchIds) : [a.branchId!]
    return {
      items: await this.funds.list(
        branchIds,
        a.permissions.has('cashbook.fund.create') || a.permissions.has('cashbook.fund.update'),
        a,
      ),
      nextCursor: null,
    }
  }

  /** CR-041: người chọn được khi phân quyền tài khoản ngân hàng / ví. */
  @Get('funds/user-options')
  @BranchScope()
  async fundUserOptions(@CurrentAuth() a: AuthContext) {
    if (!a.permissions.has('cashbook.fund.create') && !a.permissions.has('cashbook.fund.update'))
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền quản lý tài khoản ngân hàng, ví')
    return { items: await this.funds.userOptions(), nextCursor: null }
  }

  /** Kiểm người lập / sửa tài khoản có quyền quản lý quỹ ở mọi chi nhánh áp dụng ("Toàn hệ thống" = mọi chi nhánh). */
  private async assertManageBranches(
    a: AuthContext,
    branchIds: string[],
    allBranches: boolean | undefined,
    key: 'cashbook.fund.create' | 'cashbook.fund.update',
  ) {
    if (a.isOwner) return
    const ids = allBranches
      ? (await this.pool.query<{ id: string }>(`SELECT id FROM branches`)).rows.map((x) => x.id)
      : branchIds
    for (const br of ids)
      if (br !== a.branchId) {
        const acc = await this.perms.branchAccess(this.pool, a.userId, br, false)
        if (!acc.permissions.has(key))
          throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không quản lý quỹ ở chi nhánh này', {
            branchId: br,
          })
      }
  }

  @Post('funds')
  @RequirePermission('cashbook.fund.create')
  async createFund(@CurrentAuth() a: AuthContext, @Body() b: FundDtoIn) {
    await this.assertManageBranches(a, b.branchIds, b.allBranches, 'cashbook.fund.create')
    return this.funds.get(await this.funds.create(a, b))
  }

  @Put('funds/:id')
  @RequirePermission('cashbook.fund.update')
  async updateFund(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: FundUpdateDto,
  ) {
    const f = await this.funds.get(id)
    if (!a.isOwner && !f.branchIds.includes(a.branchId!))
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Quỹ không thuộc chi nhánh này')
    if (b.branchIds || b.allBranches)
      await this.assertManageBranches(a, b.branchIds ?? [], b.allBranches, 'cashbook.fund.update')
    await this.funds.update(a, id, b)
    return this.funds.get(id)
  }

  /** Tồn đầu / thu / chi / tồn cuối (từ fund_daily) của các quỹ, ở chi nhánh đang làm việc. */
  @Get('summary')
  @RequirePermission('cashbook.fund.view')
  async summary(@CurrentAuth() a: AuthContext, @Query() q: VoucherQuery) {
    const { fundIds, branchIds, from, to } = await this.scope(a, q)
    const s = await CashQuery.fundSummary(this.pool, { fundIds, branchIds, from, to })
    return {
      from,
      to,
      opening: s.opening.toString(),
      totalIn: s.totalIn.toString(),
      totalOut: s.totalOut.toString(),
      closing: s.closing.toString(),
    }
  }

  /** Như /summary cho 1 quỹ (đường dẫn trong 02-api §4). */
  @Get('funds/:id/summary')
  @RequirePermission('cashbook.fund.view')
  fundSummary(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Query() q: VoucherQuery) {
    return this.summary(a, { ...q, fundIds: id, fundId: undefined })
  }

  /**
   * Phạm vi sổ quỹ: chi nhánh (1 — `branchId`, hoặc nhiều — `branchIds`, CR-041: xét quyền xem sổ quỹ từng chi nhánh;
   * `all` bỏ qua chi nhánh không có quyền), quỹ dùng ở các chi nhánh đó mà người này được phân quyền, lọc loại quỹ.
   */
  /** Chi nhánh trong phạm vi mà người xem được phiếu của nhân viên khác; null = mọi chi nhánh (không lọc). */
  private async ownOnly(
    a: AuthContext,
    branchIds: string[],
  ): Promise<{ userId: string; exceptBranchIds: string[] } | undefined> {
    if (a.isOwner) return undefined
    const sees: string[] = []
    for (const b of branchIds) {
      const perms =
        b === a.branchId
          ? a.permissions
          : (await this.perms.branchAccess(this.pool, a.userId, b, false)).permissions
      if (perms.has('inventory.other_staff.view')) sees.push(b)
    }
    return sees.length === branchIds.length ? undefined : { userId: a.userId, exceptBranchIds: sees }
  }

  private async scope(a: AuthContext, q: VoucherQuery) {
    const branchIds = await this.branchScope(a, q.branchIds, q.branchId)
    const visible = (await this.funds.list(branchIds, true, a)).filter(
      (f) => !q.fundType || f.type === q.fundType,
    )
    const usable = visible.map((f) => f.id)
    const wanted = q.fundIds ?? q.fundId
    const fundIds = wanted ? wanted.split(',').filter((x) => usable.includes(x)) : usable
    const today = businessDate(new Date())
    return { fundIds, branchIds, from: q.from ?? today.slice(0, 8) + '01', to: q.to ?? today }
  }

  private async branchScope(a: AuthContext, raw?: string, single?: string): Promise<string[]> {
    if (!raw) {
      const branchId = single ?? a.branchId!
      if (branchId !== a.branchId && !(await this.transfers.viewableBranches(a, [branchId])).length)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Không xem được sổ quỹ chi nhánh này', { branchId })
      return [branchId]
    }
    let ids: string[]
    if (raw === 'all')
      ids = (
        await this.pool.query<{ id: string }>(
          a.isOwner
            ? `SELECT id FROM branches ORDER BY code`
            : `SELECT b.id FROM branches b JOIN user_branch_roles u ON u.branch_id = b.id AND u.user_id = $1 ORDER BY b.code`,
          a.isOwner ? [] : [a.userId],
        )
      ).rows.map((x) => x.id)
    else {
      ids = [
        ...new Set(
          raw
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
        ),
      ]
      if (!ids.every(isUuid)) throw new DomainError('VALIDATION_FAILED', 'branchIds không hợp lệ')
    }
    const ok = await this.transfers.viewableBranches(a, ids)
    if (raw !== 'all' && ok.length !== ids.length)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Không xem được sổ quỹ chi nhánh này', {
        branchId: ids.find((x) => !ok.includes(x)),
      })
    if (!ok.length) throw new DomainError('BRANCH_SCOPE_DENIED', 'Không xem được sổ quỹ chi nhánh nào')
    return ok
  }

  /** Sổ quỹ: mọi phiếu thu / chi (tự động + tay + phiếu đảo). */
  @Get('vouchers')
  @RequirePermission('cashbook.fund.view')
  async vouchers(@CurrentAuth() a: AuthContext, @Query() q: VoucherQuery) {
    const s = await this.scope(a, q)
    const page = await CashQuery.vouchers(this.pool, {
      ...s,
      direction: q.direction,
      voucherTypeId: q.typeId,
      q: q.q,
      status: q.status,
      businessResult: q.businessResult === undefined ? undefined : q.businessResult === 'true',
      createdBy: q.createdBy,
      // CR-059 / CR-061: không có quyền xem phiếu của nhân viên khác → chỉ phiếu mình lập; quyền xét ở TỪNG chi nhánh của sổ quỹ.
      ownOnly: await this.ownOnly(a, s.branchIds),
      partnerType: q.partnerType,
      cursor: q.cursor,
      limit: q.limit ? Number.parseInt(q.limit, 10) : undefined,
    })
    return {
      items: page.items.map((v) => ({
        ...v,
        amount: v.amount.toString(),
        txnTime: v.txnTime.toISOString(),
        isReversal: !!v.reversesVoucherId,
      })),
      nextCursor: page.nextCursor,
    }
  }

  // ───────────── Chuyển tiền giữa chi nhánh (CR-041) ─────────────
  @Get('branch-transfers')
  @RequirePermission('cashbook.fund.view')
  async listBranchTransfers(@CurrentAuth() a: AuthContext, @Query() q: BranchTransferQuery) {
    const branchIds = await this.branchScope(a, q.branchIds)
    return {
      items: await this.transfers.list({
        branchIds,
        direction: q.direction,
        status: q.status?.split(',') as ('SENT' | 'RECEIVED' | 'CANCELLED')[] | undefined,
        q: q.q,
      }),
      pendingIn: await this.transfers.pendingCount(a.branchId!),
      nextCursor: null,
    }
  }

  /** Chi nhánh nhận được tiền (mọi chi nhánh đang hoạt động trừ chi nhánh đang làm). */
  @Get('branch-transfers/branches')
  @RequirePermission('cashbook.payment.create')
  async transferBranches(@CurrentAuth() a: AuthContext) {
    const r = await this.pool.query<{ id: string; code: string; name: string }>(
      `SELECT id, code, name FROM branches WHERE status = 'ACTIVE' AND id <> $1 ORDER BY code`,
      [a.branchId],
    )
    return { items: r.rows, nextCursor: null }
  }

  @Get('branch-transfers/:id')
  @RequirePermission('cashbook.fund.view')
  async getBranchTransfer(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const t = await this.transfers.get(id)
    if (!(await this.transfers.viewableBranches(a, [t.fromBranchId, t.toBranchId])).length)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu thuộc chi nhánh khác')
    return t
  }

  /** Gửi tiền sang chi nhánh khác: phiếu chi ở quỹ gửi; chi nhánh nhận bấm Nhận → phiếu thu vào tiền mặt. */
  @Post('branch-transfers')
  @RequirePermission('cashbook.payment.create')
  @ApiIdempotency()
  sendBranchTransfer(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Body() b: BranchTransferDtoIn,
  ) {
    return this.transfers.send(a, key, b)
  }

  @Post('branch-transfers/:id/receive')
  @RequirePermission('cashbook.receipt.create')
  @HttpCode(200)
  receiveBranchTransfer(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.transfers.receive(a, id)
  }

  @Post('branch-transfers/:id/cancel')
  @RequirePermission('cashbook.voucher.cancel')
  @HttpCode(200)
  @ApiIdempotency()
  cancelBranchTransfer(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: CancelDto,
  ) {
    return this.transfers.cancel(a, key, id, b.reason)
  }

  // ───────────── Loại thu / chi ─────────────
  @Get('voucher-types')
  @RequirePermission('cashbook.fund.view')
  async types(@Query() q: TypeQuery) {
    return { items: await this.funds.voucherTypes(q.direction), nextCursor: null }
  }

  @Post('voucher-types')
  @RequirePermission('cashbook.fund.create')
  async createType(@CurrentAuth() a: AuthContext, @Body() b: TypeDtoIn) {
    return this.funds.voucherType(await this.funds.createType(a, b))
  }

  @Put('voucher-types/:id')
  @RequirePermission('cashbook.fund.update')
  async updateType(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: TypeUpdateDto,
  ) {
    await this.funds.updateType(a, id, b)
    return this.funds.voucherType(id)
  }

  // ───────────── Phiếu thu / chi tay ─────────────
  /** Lập phiếu thu / chi (luôn hoàn thành). Quyền thu / chi kiểm theo loại phiếu. */
  @Post('cash-docs')
  @RequirePermission('cashbook.fund.view')
  @ApiIdempotency()
  createCash(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: CashDocDtoIn) {
    return this.docs.postCash(a, key, b)
  }

  @Post('cash-docs/fund-transfer')
  @RequirePermission('cashbook.fund.view')
  @ApiIdempotency()
  transfer(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: TransferDto) {
    return this.docs.fundTransfer(a, key, b)
  }

  @Get('cash-docs/:id')
  @RequirePermission('cashbook.fund.view')
  async getCash(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const d = await this.docs.get(id)
    if (d.branchId !== a.branchId && !a.isOwner)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu thuộc chi nhánh khác')
    await this.funds.assertVisible(this.pool, d.fundId, a)
    assertOwnBackDoc(a, [d.createdBy], 'phiếu thu chi') // CR-059
    return d
  }

  @Post('cash-docs/:id/cancel')
  @BranchScope() // CR-050: quyền Sổ quỹ · Hủy HOẶC Thanh toán · Hủy của khách / NCC — kiểm trong CashDocsService.cancel
  @HttpCode(200)
  @ApiIdempotency()
  async cancelCash(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: CancelDto,
  ) {
    const d = await this.docs.get(id)
    assertOwnBackDoc(a, [d.createdBy], 'phiếu thu chi') // CR-059
    return this.docs.cancel(a, key, d.docType, id, b.reason)
  }

  @Post('cash-docs/:id/replace')
  @BranchScope() // CR-050: Sổ quỹ · Cập nhật HOẶC Thanh toán · Cập nhật của khách / NCC
  @HttpCode(200)
  @ApiIdempotency()
  replaceCash(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: CashDocDtoIn,
  ) {
    return this.docs.replaceCash(a, key, id, b)
  }

  // ───────────── Công nợ ─────────────
  @Post('debt-payments/preview')
  @RequirePermission('cashbook.fund.view')
  @HttpCode(200)
  preview(@CurrentAuth() a: AuthContext, @Body() b: PartnerAmountDto) {
    return this.docs.previewAllocation(a, b)
  }

  @Post('payment-discounts')
  @RequirePermission('cashbook.fund.view')
  @ApiIdempotency()
  discount(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: DiscountDto) {
    return this.docs.paymentDiscount(a, key, b)
  }

  @Post('payment-discounts/:id/cancel')
  @RequirePermission('cashbook.fund.view')
  @HttpCode(200)
  @ApiIdempotency()
  cancelDiscount(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: CancelDto,
  ) {
    return this.docs.cancel(a, key, 'CKTT', id, b.reason)
  }

  @Post('debt-adjustments')
  @BranchScope() // quyền Điều chỉnh công nợ kiểm trong service
  @ApiIdempotency()
  adjust(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: AdjustDto) {
    return this.docs.debtAdjustment(a, key, b)
  }

  @Post('debt-adjustments/:id/cancel')
  @BranchScope() // CR-050: quyền Hủy điều chỉnh kiểm trong service
  @HttpCode(200)
  @ApiIdempotency()
  cancelAdjust(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: CancelDto,
  ) {
    return this.docs.cancel(a, key, 'DCN', id, b.reason)
  }
}
