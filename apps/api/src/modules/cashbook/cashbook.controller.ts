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
  type AuthContext,
  CurrentAuth,
  IdempotencyKey,
  IsDecimalString,
  IsInList,
  IsUuidList,
  IsUuidStr,
  PermissionService,
  RequirePermission,
  UuidPipe,
} from '../platform'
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
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d+$/) cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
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
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  // ───────────── Quỹ ─────────────
  @Get('funds')
  @RequirePermission('cashbook.fund.view')
  async listFunds(@CurrentAuth() a: AuthContext) {
    return {
      items: await this.funds.list(a.branchId!, a.permissions.has('cashbook.fund.manage')),
      nextCursor: null,
    }
  }

  @Post('funds')
  @RequirePermission('cashbook.fund.manage')
  async createFund(@CurrentAuth() a: AuthContext, @Body() b: FundDtoIn) {
    for (const br of b.branchIds)
      if (!a.isOwner && br !== a.branchId) {
        const acc = await this.perms.branchAccess(this.pool, a.userId, br, false)
        if (!acc.permissions.has('cashbook.fund.manage'))
          throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không quản lý quỹ ở chi nhánh này', {
            branchId: br,
          })
      }
    return this.funds.get(await this.funds.create(a, b))
  }

  @Put('funds/:id')
  @RequirePermission('cashbook.fund.manage')
  async updateFund(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: FundUpdateDto,
  ) {
    const f = await this.funds.get(id)
    if (!a.isOwner && !f.branchIds.includes(a.branchId!))
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Quỹ không thuộc chi nhánh này')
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

  private async scope(a: AuthContext, q: VoucherQuery) {
    const branchId = q.branchId ?? a.branchId!
    if (branchId !== a.branchId && !a.isOwner) {
      const acc = await this.perms.branchAccess(this.pool, a.userId, branchId, false)
      if (!acc.permissions.has('cashbook.fund.view'))
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Không xem được sổ quỹ chi nhánh này', { branchId })
    }
    const usable = (await this.funds.list(branchId, true)).map((f) => f.id)
    const wanted = q.fundIds ?? q.fundId
    const fundIds = wanted ? wanted.split(',').filter((x) => usable.includes(x)) : usable
    const today = businessDate(new Date())
    return { fundIds, branchIds: [branchId], from: q.from ?? today.slice(0, 8) + '01', to: q.to ?? today }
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

  // ───────────── Loại thu / chi ─────────────
  @Get('voucher-types')
  @RequirePermission('cashbook.fund.view')
  async types(@Query() q: TypeQuery) {
    return { items: await this.funds.voucherTypes(q.direction), nextCursor: null }
  }

  @Post('voucher-types')
  @RequirePermission('cashbook.fund.manage')
  async createType(@CurrentAuth() a: AuthContext, @Body() b: TypeDtoIn) {
    return this.funds.voucherType(await this.funds.createType(a, b))
  }

  @Put('voucher-types/:id')
  @RequirePermission('cashbook.fund.manage')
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
    return d
  }

  @Post('cash-docs/:id/cancel')
  @RequirePermission('cashbook.voucher.cancel')
  @HttpCode(200)
  @ApiIdempotency()
  async cancelCash(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: CancelDto,
  ) {
    const d = await this.docs.get(id)
    return this.docs.cancel(a, key, d.docType, id, b.reason)
  }

  @Post('cash-docs/:id/replace')
  @RequirePermission('cashbook.voucher.update')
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
  @RequirePermission('cashbook.fund.view')
  @ApiIdempotency()
  adjust(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: AdjustDto) {
    return this.docs.debtAdjustment(a, key, b)
  }

  @Post('debt-adjustments/:id/cancel')
  @RequirePermission('cashbook.fund.view')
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
