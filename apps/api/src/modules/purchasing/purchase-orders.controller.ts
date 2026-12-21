/** Đặt hàng nhập (DHN — CR-065): API phiếu đặt hàng gửi nhà cung cấp (không ghi sổ). Giá nhập trả ra qua `hidePurchasePrices`. */
import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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
  IsUuidList,
  IsUuidStr,
  RequirePermission,
  Trim,
  UuidPipe,
} from '../platform'
import { hidePurchasePrices } from './price-view'
import { PurchaseOrdersService } from './purchase-orders.service'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const MONEY = { maxScale: 0 }
const STATUS = /^(DRAFT|CONFIRMED|COMPLETED|CANCELLED)(,(DRAFT|CONFIRMED|COMPLETED|CANCELLED))*$/

class PurchaseOrderLineDto {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiProperty({ example: '10' }) @IsDecimalString({ maxScale: 4 }) qty!: string
  @ApiPropertyOptional({ type: String, nullable: true, example: '25000', description: 'Giá nhập dự kiến' })
  @IsOptional()
  @IsDecimalString({ maxScale: 4 })
  unitPrice?: string | null
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '5000',
    description: 'Giảm giá dòng (số tiền)',
  })
  @IsOptional()
  @IsDecimalString(MONEY)
  discount?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
}
class PurchaseOrderCostDto {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Loại chi phí nhập; trống = chi phí khác (cần tên)',
  })
  @IsOptional()
  @IsUuidStr()
  costTypeId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  name?: string | null
  @ApiProperty({ example: '50000' }) @IsDecimalString(MONEY) amount!: string
}
class PurchaseOrderDepositDto {
  @ApiProperty() @IsUuidStr() fundId!: string
  @ApiPropertyOptional({ enum: ['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'] })
  @IsOptional()
  @IsIn(['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'])
  method?: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'WALLET' | 'QR'
  @ApiProperty({ example: '500000' }) @IsDecimalString(MONEY) amount!: string
}
class PurchaseOrderBody {
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() supplierId?: string | null
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '2026-12-31',
    description: 'Ngày dự kiến nhập',
  })
  @IsOptional()
  @Matches(DATE)
  expectedDate?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Giảm giá cả phiếu (số tiền)' })
  @IsOptional()
  @IsDecimalString(MONEY)
  discount?: string | null
  @ApiPropertyOptional({ type: [PurchaseOrderCostDto], description: 'Chi phí nhập trả NCC' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderCostDto)
  costs?: PurchaseOrderCostDto[]
  @ApiProperty({ type: [PurchaseOrderLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineDto)
  lines!: PurchaseOrderLineDto[]
}
class CreatePurchaseOrderBody extends PurchaseOrderBody {
  @ApiProperty({
    enum: ['draft', 'confirm'],
    description: 'draft = phiếu tạm; confirm = đã xác nhận với NCC',
  })
  @IsIn(['draft', 'confirm'])
  action!: 'draft' | 'confirm'
  @ApiPropertyOptional({
    type: PurchaseOrderDepositDto,
    nullable: true,
    description: 'Trả trước NCC lúc đặt (lập phiếu chi)',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PurchaseOrderDepositDto)
  deposit?: PurchaseOrderDepositDto | null
}
class CancelPurchaseOrderBody {
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(500) reason!: string
}
class PurchaseOrderListQuery {
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @Matches(DATE) from?: string
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @Matches(DATE) to?: string
  @ApiPropertyOptional({ description: 'DRAFT,CONFIRMED,COMPLETED,CANCELLED (cách nhau dấu phẩy)' })
  @IsOptional()
  @Matches(STATUS)
  status?: string
  @ApiPropertyOptional({ description: 'Mã phiếu, tên / mã NCC, mã / tên hàng (không dấu, nhiều từ)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string
  @ApiPropertyOptional({ description: '1 hoặc nhiều NCC cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  supplierId?: string
  @ApiPropertyOptional({ description: 'Người tạo — 1 hoặc nhiều' })
  @IsOptional()
  @IsUuidList()
  createdBy?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}

@ApiTags('purchasing')
@ApiBearerAuth()
@Controller('api/v1/purchasing/purchase-orders')
export class PurchaseOrdersController {
  constructor(private readonly orders: PurchaseOrdersService) {}

  @Get()
  @RequirePermission('purchasing.order.view')
  async list(@CurrentAuth() a: AuthContext, @Query() q: PurchaseOrderListQuery) {
    return hidePurchasePrices(
      a,
      await this.orders.list(a, { ...q, limit: q.limit ? Number.parseInt(q.limit, 10) : undefined }),
    )
  }

  /** Tạo phiếu tạm hoặc phiếu đã xác nhận với NCC. Không ghi sổ. */
  @Post()
  @RequirePermission('purchasing.order.create')
  @ApiIdempotency()
  async create(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Body() b: CreatePurchaseOrderBody,
  ) {
    const { action, ...input } = b
    return hidePurchasePrices(a, await this.orders.create(a, key, action, input))
  }

  @Get(':id')
  @RequirePermission('purchasing.order.view')
  async get(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return hidePurchasePrices(a, await this.orders.get(a, id))
  }

  @Put(':id')
  @RequirePermission('purchasing.order.update')
  async update(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: PurchaseOrderBody,
  ) {
    return hidePurchasePrices(a, await this.orders.update(a, id, b))
  }

  /** Trả thêm tiền cho NCC theo phiếu đặt (lập phiếu chi "Chi trả NCC", tính vào công nợ NCC). */
  @Post(':id/deposits')
  @RequirePermission('purchasing.order.update')
  @ApiIdempotency()
  async deposit(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: PurchaseOrderDepositDto,
  ) {
    return hidePurchasePrices(a, await this.orders.addDeposit(a, key, id, b))
  }

  /** Phiếu tạm → Đã xác nhận NCC. */
  @Post(':id/confirm')
  @RequirePermission('purchasing.order.update')
  @HttpCode(200)
  async confirm(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return hidePurchasePrices(a, await this.orders.setStatus(a, id, 'CONFIRMED'))
  }

  /** Kết thúc phiếu (không nhập thêm nữa, kể cả khi chưa nhập đủ). */
  @Post(':id/complete')
  @RequirePermission('purchasing.order.update')
  @HttpCode(200)
  async complete(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return hidePurchasePrices(a, await this.orders.setStatus(a, id, 'COMPLETED'))
  }

  /** Hủy phiếu chưa có phiếu nhập còn hiệu lực. */
  @Post(':id/cancel')
  @RequirePermission('purchasing.order.cancel')
  @HttpCode(200)
  async cancel(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: CancelPurchaseOrderBody,
  ) {
    return hidePurchasePrices(a, await this.orders.setStatus(a, id, 'CANCELLED', b.reason))
  }
}
