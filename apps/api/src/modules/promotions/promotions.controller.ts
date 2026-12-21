import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator'
import { DomainError } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import { DB_POOL, type DbPool } from '../../db.provider'
import {
  type AuthContext,
  CurrentAuth,
  IsDecimalString,
  IsInList,
  IsUuidStr,
  RequirePermission,
  UuidPipe,
  Trim,
} from '../platform'
import { PromotionQuery } from './promotion.query'
import { PromotionsService } from './promotions.service'

const KINDS = ['INVOICE_DISCOUNT', 'INVOICE_GIFT', 'PRODUCT_DISCOUNT', 'BUY_GET'] as const

class PromotionIn {
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(30) code?:
    string | null
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiProperty({ enum: KINDS }) @IsIn(KINDS) kind!: (typeof KINDS)[number]
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsISO8601() startAt?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsISO8601() endAt?: string | null
  @ApiPropertyOptional({ type: [String], nullable: true })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  branchIds?: string[] | null
  @ApiPropertyOptional({ type: [String], nullable: true })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  customerGroupIds?: string[] | null
  @ApiProperty({ type: Object, description: 'Quy tắc theo loại: tiers / items / buyGet' })
  @IsObject()
  rules!: object
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class CampaignIn {
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(30) code?:
    string | null
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiProperty({ example: '50000' }) @IsDecimalString() value!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString() minInvoiceTotal?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsISO8601() startAt?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsISO8601() endAt?: string | null
  @ApiPropertyOptional({ type: [String], nullable: true })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  branchIds?: string[] | null
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class IssueIn {
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(1000) count?: number
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  codes?: string[]
}
class ListQuery {
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional({ enum: ['valid', 'expired'], description: 'Hiệu lực: còn / hết hiệu lực' })
  @IsOptional()
  @IsIn(['valid', 'expired'])
  validity?: string
  @ApiPropertyOptional({
    description: 'Hình thức — 1 hoặc nhiều: INVOICE_DISCOUNT, INVOICE_GIFT, PRODUCT_DISCOUNT, BUY_GET',
  })
  @IsOptional()
  @IsInList(['INVOICE_DISCOUNT', 'INVOICE_GIFT', 'PRODUCT_DISCOUNT', 'BUY_GET'])
  kind?: string
}
class CheckQuery {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(30) code!: string
  @ApiProperty() @IsUuidStr() branchId!: string
  @ApiPropertyOptional({ description: 'Tiền khách cần trả (để kiểm mức tối thiểu)' })
  @IsOptional()
  @Matches(/^\d{1,14}(\.\d{1,4})?$/)
  total?: string
}

@ApiTags('promotions')
@ApiBearerAuth()
@Controller('api/v1/promotions')
export class PromotionsController {
  constructor(
    private readonly svc: PromotionsService,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  @Get()
  @RequirePermission('marketing.promotion.view')
  async list(@Query() q: ListQuery) {
    return { items: await this.svc.list(q), nextCursor: null }
  }

  @Get('vouchers/check')
  @RequirePermission('sales.invoice.create')
  async check(@Query() q: CheckQuery) {
    const v = await PromotionQuery.voucherForSale(this.pool, q.code, q.branchId, new Date())
    if (q.total !== undefined && toD(q.total).lt(v.minInvoiceTotal))
      throw new DomainError(
        'VOUCHER_INVALID',
        `Voucher ${v.code} dùng cho hóa đơn từ ${v.minInvoiceTotal.toString()}đ`,
      )
    return {
      id: v.id,
      code: v.code,
      value: v.value.toString(),
      minInvoiceTotal: v.minInvoiceTotal.toString(),
      campaignName: v.campaignName,
    }
  }

  @Get('voucher-campaigns')
  @RequirePermission('marketing.voucher.view')
  async campaigns() {
    return { items: await this.svc.campaigns(), nextCursor: null }
  }

  @Get('voucher-campaigns/:id')
  @RequirePermission('marketing.voucher.view')
  campaign(@Param('id', UuidPipe) id: string) {
    return this.svc.campaign(id)
  }

  @Post('voucher-campaigns')
  @RequirePermission('marketing.voucher.create')
  createCampaign(@CurrentAuth() a: AuthContext, @Body() b: CampaignIn) {
    return this.svc.saveCampaign(a, b)
  }

  @Put('voucher-campaigns/:id')
  @RequirePermission('marketing.voucher.update')
  updateCampaign(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: CampaignIn) {
    return this.svc.saveCampaign(a, b, id)
  }

  @Get('voucher-campaigns/:id/vouchers')
  @RequirePermission('marketing.voucher.view')
  async vouchers(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return { items: await this.svc.vouchers(id, a), nextCursor: null }
  }

  @Post('voucher-campaigns/:id/vouchers')
  @RequirePermission('marketing.voucher.issue')
  async issue(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: IssueIn) {
    return { items: await this.svc.issue(a, id, b), nextCursor: null }
  }

  @Post('vouchers/:id/cancel')
  @HttpCode(204)
  @RequirePermission('marketing.voucher.delete')
  async cancelVoucher(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.svc.cancelVoucher(a, id)
  }

  @Get(':id')
  @RequirePermission('marketing.promotion.view')
  get(@Param('id', UuidPipe) id: string) {
    return this.svc.get(id)
  }

  @Post()
  @RequirePermission('marketing.promotion.create')
  create(@CurrentAuth() a: AuthContext, @Body() b: PromotionIn) {
    return this.svc.create(a, b)
  }

  @Put(':id')
  @RequirePermission('marketing.promotion.update')
  update(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: PromotionIn) {
    return this.svc.update(a, id, b)
  }
}
