import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator'
import {
  ApiIdempotency,
  type AuthContext,
  BranchScope,
  CurrentAuth,
  IdempotencyKey,
  IsDecimalString,
  IsInList,
  IsUuidList,
  IsUuidStr,
  RequirePermission,
  UuidPipe,
} from '../platform'
import { InvoicesService } from './invoices.service'
import { SalesAlerts } from './sales-alerts'
import { ReturnsService } from './returns.service'
import { SalesSetupService } from './sales-setup.service'
import { ShiftsService } from './shifts.service'

const MONEY = { maxScale: 0 }
const METHODS = ['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR', 'VOUCHER', 'POINTS'] as const

export class SaleLineDto {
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
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Dòng do khuyến mại tạo / giảm — máy chủ bỏ hiệu lực cũ và áp lại',
  })
  @IsOptional()
  @IsUuidStr()
  promotionId?: string | null
  @ApiPropertyOptional({ type: [String], nullable: true, description: 'Serial / IMEI bán ra (CR-035)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  serials?: string[] | null
}
class SurchargeDto {
  @ApiProperty() @IsUuidStr() surchargeTypeId!: string
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Chỉ cho loại nhập tay' })
  @IsOptional()
  @IsDecimalString(MONEY)
  amount?: string | null
}
export class SalePaymentDto {
  @ApiProperty({ enum: METHODS }) @IsIn(METHODS) method!: (typeof METHODS)[number]
  @ApiProperty({ example: '100000' }) @IsDecimalString(MONEY) amount!: string
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Tài khoản nhận (không phải tiền mặt)' })
  @IsOptional()
  @IsUuidStr()
  fundId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(100) bankRef?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Phương thức VOUCHER: mã voucher' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  voucherCode?: string | null
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Phương thức POINTS: số điểm đổi (số nguyên)',
  })
  @IsOptional()
  @IsDecimalString({ maxScale: 0 })
  points?: string | null
}
export class QuoteBody {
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
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Giảm giá hóa đơn do khuyến mại (máy chủ tính lại)',
  })
  @IsOptional()
  @IsUuidStr()
  promotionId?: string | null
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Gói 5: lập từ phiếu đặt hàng — tự trừ tiền cọc, giữ giá đã chốt trên phiếu đặt',
  })
  @IsOptional()
  @IsUuidStr()
  orderId?: string | null
}
export class InvoiceBody extends QuoteBody {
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
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'Giờ bán (ISO) — lệch giờ máy chủ > 60 giây cần quyền sales.invoice.change_time (KV-003); chỉ dùng khi lập mới',
  })
  @IsOptional()
  @IsISO8601()
  saleTime?: string | null
}
class InvoiceCancelBody {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason!: string
  @ApiPropertyOptional({ description: 'true (mặc định): hủy kèm phiếu thu' })
  @IsOptional()
  @IsBoolean()
  cancelLinkedVouchers?: boolean
}
const DATE = /^\d{4}-\d{2}-\d{2}$/
class InvoiceLinesQuery {
  @ApiProperty({ description: 'id hóa đơn, cách nhau dấu phẩy (tối đa 500)' })
  @Matches(/^[0-9a-f-]{36}(,[0-9a-f-]{36}){0,499}$/i)
  ids!: string
  @ApiPropertyOptional() @IsOptional() @IsString() branchIds?: string
}
class ListQuery {
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string
  @ApiPropertyOptional({ description: 'COMPLETED,CANCELLED' })
  @IsOptional()
  @Matches(/^(COMPLETED|CANCELLED)(,(COMPLETED|CANCELLED))*$/)
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() customerId?: string
  @ApiPropertyOptional({ description: 'Người bán — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  soldBy?: string
  @ApiPropertyOptional({
    description: `Phương thức thanh toán — 1 hoặc nhiều, cách dấu phẩy: ${[...METHODS, 'DEPOSIT'].join(', ')}`,
  })
  @IsOptional()
  @IsInList([...METHODS, 'DEPOSIT'])
  method?: string
  @ApiPropertyOptional({ enum: ['web', 'pos', 'offline'] })
  @IsOptional()
  @IsIn(['web', 'pos', 'offline'])
  source?: string
  @ApiPropertyOptional({ description: 'Mã / tên hàng có trong hóa đơn (KV-016)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  product?: string
  @ApiPropertyOptional({ description: 'Kênh bán (vòng 5) — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  saleChannelId?: string
  @ApiPropertyOptional({ description: 'Người tạo / thu ngân (vòng 5) — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  createdBy?: string
  @ApiPropertyOptional({ enum: ['yes', 'no'], description: 'Có / không có phiếu trả hàng (vòng 5)' })
  @IsOptional()
  @IsIn(['yes', 'no'])
  returned?: 'yes' | 'no'
  @ApiPropertyOptional({
    description: 'Bảng giá — 1 hoặc nhiều id cách dấu phẩy; `general` = bảng giá chung',
  })
  @IsOptional()
  @Matches(/^(general|[0-9a-f-]{36})(,(general|[0-9a-f-]{36})){0,49}$/i)
  priceBookId?: string
  @ApiPropertyOptional({ description: 'Vòng 7: nhiều chi nhánh — id cách dấu phẩy hoặc `all`' })
  @IsOptional()
  @Matches(/^(all|[0-9a-f-]{36}(,[0-9a-f-]{36}){0,99})$/i)
  branchIds?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
/** Vòng 5 (KV-027): sửa thông tin không ảnh hưởng sổ của hóa đơn. */
class InvoiceInfoBody {
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() soldBy?: string
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsUuidStr()
  saleChannelId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(1000)
  note?: string | null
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
class ReturnLineDto {
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Trả theo hóa đơn: dòng hóa đơn gốc' })
  @IsOptional()
  @IsUuidStr()
  invoiceLineId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Trả nhanh: hàng' })
  @IsOptional()
  @IsUuidStr()
  productId?: string | null
  @ApiProperty({ example: '1' }) @IsDecimalString({ maxScale: 4 }) qty!: string
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Trả nhanh: giá trả' })
  @IsOptional()
  @IsDecimalString({ maxScale: 4 })
  unitPrice?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
  @ApiPropertyOptional({ type: [String], nullable: true, description: 'Serial / IMEI khách trả (CR-035)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  serials?: string[] | null
}
class ReturnSurchargeDto {
  @ApiProperty() @IsUuidStr() surchargeTypeId!: string
  @ApiProperty() @IsDecimalString(MONEY) amount!: string
}
class ExchangeDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(/^(GENERAL|[0-9a-f-]{36})$/i)
  priceBookId?: string | null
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
  @ApiPropertyOptional({
    type: [SalePaymentDto],
    description: 'Khách trả thêm phần chênh (trống = tiền mặt)',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalePaymentDto)
  payments?: SalePaymentDto[]
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDecimalString(MONEY)
  expectedTotal?: string | null
}
class ReturnBody {
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Trống = trả nhanh' })
  @IsOptional()
  @IsUuidStr()
  invoiceId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() warehouseId?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Chỉ trả nhanh' })
  @IsOptional()
  @IsUuidStr()
  customerId?: string | null
  @ApiProperty({ type: [ReturnLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ReturnLineDto)
  lines!: ReturnLineDto[]
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString(MONEY) returnFee?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString(MONEY) discount?:
    string | null
  @ApiPropertyOptional({ type: [ReturnSurchargeDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReturnSurchargeDto)
  surcharges?: ReturnSurchargeDto[]
  @ApiPropertyOptional({
    type: [SalePaymentDto],
    description: 'Tiền hoàn (trống = hoàn đủ tiền mặt; khách có hồ sơ: phần thiếu ghi có)',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalePaymentDto)
  refunds?: SalePaymentDto[]
  @ApiPropertyOptional({ type: ExchangeDto, nullable: true, description: 'Đổi hàng: hàng mua mới' })
  @IsOptional()
  @ValidateNested()
  @Type(() => ExchangeDto)
  exchange?: ExchangeDto | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class ReturnListQuery {
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^(COMPLETED|CANCELLED)(,(COMPLETED|CANCELLED))*$/)
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() invoiceId?: string
  @ApiPropertyOptional({ description: 'H10: khách' }) @IsOptional() @IsUuidStr() customerId?: string
  @ApiPropertyOptional({ description: 'H10: BY_INVOICE,QUICK,EXCHANGE,DELIVERY_RETURN (cách dấu phẩy)' })
  @IsOptional()
  @Matches(/^(BY_INVOICE|QUICK|EXCHANGE|DELIVERY_RETURN)(,(BY_INVOICE|QUICK|EXCHANGE|DELIVERY_RETURN))*$/)
  type?: string
  @ApiPropertyOptional({ description: 'H10: người tạo (1 hoặc nhiều, cách dấu phẩy)' })
  @IsOptional()
  @IsUuidList()
  createdBy?: string
  @ApiPropertyOptional({ description: 'H10: người nhận trả (1 hoặc nhiều, cách dấu phẩy)' })
  @IsOptional()
  @IsUuidList()
  receivedBy?: string
  @ApiPropertyOptional({ description: 'Kênh bán của hóa đơn gốc (1 hoặc nhiều, cách dấu phẩy)' })
  @IsOptional()
  @IsUuidList()
  saleChannelId?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class ChannelBody {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
}

// ───────────── Ca (S16) ─────────────
class OpenShiftBody {
  @ApiProperty({ example: '500000', description: 'Tiền mặt đầu ca' })
  @IsDecimalString(MONEY)
  openingCash!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
}
class CashCountDto {
  @ApiProperty({ example: 500000 }) @IsInt() @Min(1) @Max(10_000_000) denomination!: number
  @ApiProperty({ example: 3 }) @IsInt() @Min(0) @Max(1_000_000) count!: number
}
class CloseShiftBody {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Tiền mặt thực tế; trống = tổng đếm theo mệnh giá',
  })
  @IsOptional()
  @IsDecimalString(MONEY)
  actualCash?: string | null
  @ApiPropertyOptional({ type: [CashCountDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => CashCountDto)
  cashCounts?: CashCountDto[]
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Bắt buộc khi chênh lệch vượt ngưỡng' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  differenceReason?: string | null
}
class ShiftListQuery {
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() userId?: string
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string
  @ApiPropertyOptional({ enum: ['OPEN', 'CLOSED'] }) @IsOptional() @IsIn(['OPEN', 'CLOSED']) status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}

class PosEventLine {
  @ApiProperty() @IsString() @MaxLength(60) code!: string
  @ApiProperty() @IsString() @MaxLength(300) name!: string
  @ApiProperty() @IsDecimalString() qty!: string
}
class PosEventBody {
  @ApiProperty({ description: 'id sự kiện do máy sinh (gửi lại không báo trùng)' }) @IsUuidStr() id!: string
  @ApiProperty({ enum: ['PROVISIONAL_PRINT', 'CART_DISCARDED', 'PAID_LESS'] })
  @IsIn(['PROVISIONAL_PRINT', 'CART_DISCARDED', 'PAID_LESS'])
  kind!: 'PROVISIONAL_PRINT' | 'CART_DISCARDED' | 'PAID_LESS'
  @ApiProperty({ description: 'Tổng tiền trên phiếu tạm tính' }) @IsDecimalString() total!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString() finalTotal?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  invoiceCode?: string | null
  @ApiPropertyOptional({ type: [PosEventLine] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PosEventLine)
  lines?: PosEventLine[]
}

@ApiTags('sales')
@ApiBearerAuth()
@Controller('api/v1/sales')
export class SalesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly setup: SalesSetupService,
    private readonly returns: ReturnsService,
    private readonly shifts: ShiftsService,
    private readonly alerts: SalesAlerts,
  ) {}

  /** CR-063: máy bán báo việc in tạm tính / bỏ giỏ hàng sau khi in / lập hóa đơn thấp hơn số đã in. */
  @Post('pos-events')
  @RequirePermission('sales.invoice.create')
  @HttpCode(204)
  async posEvent(@CurrentAuth() a: AuthContext, @Body() b: PosEventBody): Promise<void> {
    await this.alerts.posEvent(a, b)
  }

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

  /** KV-043: file chi tiết (mỗi dòng hàng 1 dòng) cho các hóa đơn đang xem. */
  @Get('invoices/export-lines')
  @RequirePermission('sales.invoice.view', 'sales.invoice.export') // CR-059: quyền "Xuất file" có tác dụng thật
  exportLines(@CurrentAuth() a: AuthContext, @Query() q: InvoiceLinesQuery) {
    return this.invoices.exportLines(a, [...new Set(q.ids.split(','))], q.branchIds)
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

  /** Vòng 5 (KV-027): đổi người bán / kênh bán / ghi chú — không đổi tiền, hàng, giờ (không ghi sổ lại). */
  @Put('invoices/:id/info')
  @RequirePermission('sales.invoice.update_info')
  updateInfo(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: InvoiceInfoBody) {
    return this.invoices.updateInfo(a, id, b)
  }

  /** Sao chép: dữ liệu mở giỏ hàng mới (giá lấy lại theo bảng giá hiện tại). */
  @Post('invoices/:id/copy')
  @RequirePermission('sales.invoice.create', 'sales.invoice.copy')
  @HttpCode(200)
  copy(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.invoices.copy(a, id)
  }

  // ───────────── Trả hàng / đổi hàng (S13) ─────────────
  /** SL còn trả được từng dòng + tiền hoàn nếu trả hết; cảnh báo quá hạn trả. */
  @Get('invoices/:id/returnable')
  @RequirePermission('sales.return.create')
  returnable(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.returns.returnable(a, id)
  }

  @Post('returns/quote')
  @RequirePermission('sales.return.create')
  @HttpCode(200)
  returnQuote(@CurrentAuth() a: AuthContext, @Body() b: ReturnBody) {
    return this.returns.quote(a, b)
  }

  /** Trả theo hóa đơn / trả nhanh / đổi hàng (kèm `exchange` → phiếu trả + hóa đơn mới trong 1 giao dịch). */
  @Post('returns')
  @RequirePermission('sales.return.create')
  @ApiIdempotency()
  createReturn(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: ReturnBody) {
    return this.returns.create(a, key, b)
  }

  @Get('returns')
  @RequirePermission('sales.return.view')
  listReturns(@CurrentAuth() a: AuthContext, @Query() q: ReturnListQuery) {
    return this.returns.list(a, { ...q, limit: q.limit ? Number.parseInt(q.limit, 10) : undefined })
  }

  @Get('returns/:id')
  @RequirePermission('sales.return.view')
  getReturn(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.returns.get(a, id)
  }

  @Post('returns/:id/cancel')
  @RequirePermission('sales.return.cancel')
  @HttpCode(200)
  @ApiIdempotency()
  cancelReturn(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: InvoiceCancelBody,
  ) {
    return this.returns.cancel(a, key, id, b.reason, b.cancelLinkedVouchers ?? true)
  }

  // ───────────── Thu khác, kênh bán ─────────────
  @Get('surcharge-types')
  surchargeTypes(@CurrentAuth() a: AuthContext, @Query('activeOnly') activeOnly?: string) {
    // CR-050: máy bán chỉ đọc loại đang dùng; xem cả loại đã ngừng (trang quản lý) cần quyền "Thu khác · Xem".
    if (activeOnly !== 'true' && !a.isOwner && !a.permissions.has('sales.surcharge.view'))
      return this.setup.surchargeTypes(a.branchId ?? null, true)
    return this.setup.surchargeTypes(a.branchId ?? null, activeOnly === 'true')
  }

  @Post('surcharge-types')
  @RequirePermission('sales.surcharge.create')
  createSurcharge(@CurrentAuth() a: AuthContext, @Body() b: SurchargeTypeBody) {
    return this.setup.createSurcharge(a, b)
  }

  @Put('surcharge-types/:id')
  @RequirePermission('sales.surcharge.update')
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

  // ───────────── Ca làm việc / phiếu bàn giao ca KC (S16) ─────────────
  /** Ca đang mở của tôi ở chi nhánh này (+ máy bán có bắt buộc mở ca không). */
  @Get('shifts/current')
  @RequirePermission('sales.invoice.create')
  currentShift(@CurrentAuth() a: AuthContext) {
    return this.shifts.current(a)
  }

  /** Mở ca: tiền đầu ca (cần mạng). id ca = Idempotency-Key. */
  @Post('shifts/open')
  @RequirePermission('sales.invoice.create')
  @ApiIdempotency()
  openShift(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: OpenShiftBody) {
    return this.shifts.open(a, key, b)
  }

  /** Tổng ca: thu / chi theo phương thức, tiền mặt dự kiến (ca đã đóng → số đã chốt). */
  @Get('shifts/:id/summary')
  @BranchScope()
  shiftSummary(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.shifts.get(a, id)
  }

  /** Kết ca → phiếu bàn giao ca bất biến (không mở lại). */
  @Post('shifts/:id/close')
  @RequirePermission('sales.invoice.create')
  @HttpCode(200)
  closeShift(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: CloseShiftBody) {
    return this.shifts.close(a, id, b)
  }

  /** Quản lý xác nhận chênh lệch tiền của ca đã kết. */
  @Post('shifts/:id/confirm')
  @RequirePermission('sales.shift.view_others')
  @HttpCode(200)
  confirmShift(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.shifts.confirm(a, id)
  }

  /** Danh sách phiếu bàn giao ca (thiếu quyền xem ca người khác → chỉ ca của mình). */
  @Get('shifts')
  @BranchScope()
  listShifts(@CurrentAuth() a: AuthContext, @Query() q: ShiftListQuery) {
    return this.shifts.list(a, { ...q, limit: q.limit ? Number.parseInt(q.limit, 10) : undefined })
  }

  /** Nhân viên chi nhánh — chọn người bán khác trên máy bán. */
  @Get('sellers')
  @RequirePermission('sales.invoice.create')
  sellers(@CurrentAuth() a: AuthContext) {
    return this.shifts.sellers(a)
  }
}
