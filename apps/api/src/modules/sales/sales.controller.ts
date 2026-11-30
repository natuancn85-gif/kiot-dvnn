import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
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
import {
  ApiIdempotency,
  type AuthContext,
  CurrentAuth,
  IdempotencyKey,
  IsDecimalString,
  IsUuidStr,
  RequirePermission,
  UuidPipe,
} from '../platform'
import { InvoicesService } from './invoices.service'
import { SalesSetupService } from './sales-setup.service'

const MONEY = { maxScale: 0 }
const METHODS = ['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'] as const

class SaleLineDto {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiProperty({ example: '1', description: 'Hàng cân: tới 4 số lẻ (0.335)' })
  @IsDecimalString({ maxScale: 4 })
  qty!: string
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Trống = giá bảng giá; khác giá cần quyền sửa giá',
  })
  @IsOptional()
  @IsDecimalString({ maxScale: 4 })
  unitPrice?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString(MONEY) lineDiscount?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDecimalString({ maxScale: 4 })
  lineDiscountRatio?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
}
class SurchargeDto {
  @ApiProperty() @IsUuidStr() surchargeTypeId!: string
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Chỉ cho loại nhập tay' })
  @IsOptional()
  @IsDecimalString(MONEY)
  amount?: string | null
}
class SalePaymentDto {
  @ApiProperty({ enum: METHODS }) @IsIn(METHODS) method!: (typeof METHODS)[number]
  @ApiProperty({ example: '100000' }) @IsDecimalString(MONEY) amount!: string
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Tài khoản nhận (không phải tiền mặt)' })
  @IsOptional()
  @IsUuidStr()
  fundId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(100) bankRef?:
    string | null
}
class QuoteBody {
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Trống = kho mặc định của chi nhánh' })
  @IsOptional()
  @IsUuidStr()
  warehouseId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Trống = Khách lẻ' })
  @IsOptional()
  @IsUuidStr()
  customerId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: "Trống / 'GENERAL' = bảng giá chung" })
  @IsOptional()
  @Matches(/^(GENERAL|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i)
  priceBookId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() soldBy?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() saleChannelId?:
    string | null
  @ApiProperty({ type: [SaleLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => SaleLineDto)
  lines!: SaleLineDto[]
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString(MONEY) discount?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDecimalString({ maxScale: 4 })
  discountRatio?: string | null
  @ApiPropertyOptional({ type: [SurchargeDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SurchargeDto)
  surcharges?: SurchargeDto[]
  @ApiPropertyOptional({ type: [SalePaymentDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SalePaymentDto)
  payments?: SalePaymentDto[]
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class InvoiceBody extends QuoteBody {
  @ApiProperty({ type: [SalePaymentDto] })
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SalePaymentDto)
  declare payments: SalePaymentDto[]
  @ApiPropertyOptional({
    enum: ['CHANGE', 'CREDIT'],
    description: 'Chuyển khoản / thẻ trả thừa: ghi có cho khách (mặc định)',
  })
  @IsOptional()
  @IsIn(['CHANGE', 'CREDIT'])
  overpayHandling?: 'CHANGE' | 'CREDIT'
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Thu thêm nợ cũ' })
  @IsOptional()
  @IsDecimalString(MONEY)
  collectOldDebt?: string | null
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Khách cần trả màn hình đang hiện — lệch → PRICE_CHANGED',
  })
  @IsOptional()
  @IsDecimalString(MONEY)
  expectedTotal?: string | null
}
class InvoiceCancelBody {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason!: string
  @ApiPropertyOptional({ description: 'true (mặc định): hủy kèm phiếu thu' })
  @IsOptional()
  @IsBoolean()
  cancelLinkedVouchers?: boolean
}
const DATE = /^\d{4}-\d{2}-\d{2}$/
class ListQuery {
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string
  @ApiPropertyOptional({ description: 'COMPLETED,CANCELLED' })
  @IsOptional()
  @Matches(/^(COMPLETED|CANCELLED)(,(COMPLETED|CANCELLED))*$/)
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() customerId?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() soldBy?: string
  @ApiPropertyOptional({ enum: METHODS }) @IsOptional() @IsIn(METHODS) method?: string
  @ApiPropertyOptional({ enum: ['web', 'pos', 'offline'] })
  @IsOptional()
  @IsIn(['web', 'pos', 'offline'])
  source?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class SurchargeTypeBody {
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(/^[A-Za-z0-9._-]{1,20}$/)
  code?: string | null
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString(MONEY) value?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: '% tổng tiền hàng sau giảm giá' })
  @IsOptional()
  @IsDecimalString({ maxScale: 4 })
  valueRatio?: string | null
  @ApiPropertyOptional() @IsOptional() @IsBoolean() autoApply?: boolean
  @ApiPropertyOptional() @IsOptional() @IsBoolean() refundable?: boolean
  @ApiPropertyOptional({ type: [String], nullable: true, description: 'Trống = mọi chi nhánh' })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  branchIds?: string[] | null
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
}
class ChannelBody {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
}

@ApiTags('sales')
@ApiBearerAuth()
@Controller('api/v1/sales')
export class SalesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly setup: SalesSetupService,
  ) {}

  /** Tính giỏ hàng (không ghi): giá theo bảng giá, giảm giá, thuế, thu khác, làm tròn tiền mặt. */
  @Post('invoices/quote')
  @RequirePermission('sales.invoice.create')
  @HttpCode(200)
  async quote(@CurrentAuth() a: AuthContext, @Body() b: QuoteBody) {
    return (await this.invoices.quote(a, { ...b, payments: b.payments ?? [] })).quote
  }

  @Post('invoices')
  @RequirePermission('sales.invoice.create')
  @ApiIdempotency()
  create(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: InvoiceBody) {
    return this.invoices.create(a, key, b)
  }

  @Get('invoices')
  @RequirePermission('sales.invoice.view')
  list(@CurrentAuth() a: AuthContext, @Query() q: ListQuery) {
    return this.invoices.list(a, { ...q, limit: q.limit ? Number.parseInt(q.limit, 10) : undefined })
  }

  @Get('invoices/:id')
  @RequirePermission('sales.invoice.view')
  get(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.invoices.get(a, id)
  }

  /** Hủy (QĐ-11 = B): ghi đảo tại lúc hủy; ngày gốc giữ nguyên. */
  @Post('invoices/:id/cancel')
  @RequirePermission('sales.invoice.cancel')
  @HttpCode(200)
  @ApiIdempotency()
  cancel(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: InvoiceCancelBody,
  ) {
    return this.invoices.cancel(a, key, id, b.reason, b.cancelLinkedVouchers ?? true)
  }

  /** Sửa: hủy bản cũ + lập bản mới mã `.01` (cả hai mang thời điểm sửa). */
  @Post('invoices/:id/replace')
  @RequirePermission('sales.invoice.update')
  @HttpCode(200)
  @ApiIdempotency()
  replace(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: InvoiceBody,
  ) {
    return this.invoices.replace(a, key, id, b)
  }

  /** Sao chép: dữ liệu mở giỏ hàng mới (giá lấy lại theo bảng giá hiện tại). */
  @Post('invoices/:id/copy')
  @RequirePermission('sales.invoice.create')
  @HttpCode(200)
  copy(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.invoices.copy(a, id)
  }

  // ───────────── Thu khác, kênh bán ─────────────
  @Get('surcharge-types')
  surchargeTypes(@CurrentAuth() a: AuthContext, @Query('activeOnly') activeOnly?: string) {
    return this.setup.surchargeTypes(a.branchId ?? null, activeOnly === 'true')
  }

  @Post('surcharge-types')
  @RequirePermission('sales.settings.manage')
  createSurcharge(@CurrentAuth() a: AuthContext, @Body() b: SurchargeTypeBody) {
    return this.setup.createSurcharge(a, b)
  }

  @Put('surcharge-types/:id')
  @RequirePermission('sales.settings.manage')
  updateSurcharge(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: SurchargeTypeBody,
  ) {
    return this.setup.updateSurcharge(a, id, b)
  }

  @Get('sale-channels')
  saleChannels() {
    return this.setup.saleChannels()
  }

  @Post('sale-channels')
  @RequirePermission('sales.settings.manage')
  createChannel(@CurrentAuth() a: AuthContext, @Body() b: ChannelBody) {
    return this.setup.createChannel(a, b.name)
  }
}
