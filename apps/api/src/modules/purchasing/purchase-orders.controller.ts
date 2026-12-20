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
  UuidPipe,
} from '../platform'
import { hidePurchasePrices } from './price-view'
import { PurchaseOrdersService } from './purchase-orders.service'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const STATUS = /^(DRAFT|CONFIRMED|COMPLETED|CANCELLED)(,(DRAFT|CONFIRMED|COMPLETED|CANCELLED))*$/

class OrderLineDto {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiProperty({ example: '10' }) @IsDecimalString({ maxScale: 4 }) qty!: string
  @ApiPropertyOptional({ type: String, nullable: true, example: '25000', description: 'Giá nhập dự kiến' })
  @IsOptional()
  @IsDecimalString({ maxScale: 4 })
  unitPrice?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
}
class OrderBody {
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
  @ApiProperty({ type: [OrderLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => OrderLineDto)
  lines!: OrderLineDto[]
}
class CreateOrderBody extends OrderBody {
  @ApiProperty({
    enum: ['draft', 'confirm'],
    description: 'draft = phiếu tạm; confirm = đã xác nhận với NCC',
  })
  @IsIn(['draft', 'confirm'])
  action!: 'draft' | 'confirm'
}
class CancelOrderBody {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason!: string
}
class OrderListQuery {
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
  async list(@CurrentAuth() a: AuthContext, @Query() q: OrderListQuery) {
    return hidePurchasePrices(
      a,
      await this.orders.list(a, { ...q, limit: q.limit ? Number.parseInt(q.limit, 10) : undefined }),
    )
  }

  /** Tạo phiếu tạm hoặc phiếu đã xác nhận với NCC. Không ghi sổ. */
  @Post()
  @RequirePermission('purchasing.order.create')
  @ApiIdempotency()
  async create(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: CreateOrderBody) {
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
  async update(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: OrderBody) {
    return hidePurchasePrices(a, await this.orders.update(a, id, b))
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
  async cancel(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: CancelOrderBody) {
    return hidePurchasePrices(a, await this.orders.setStatus(a, id, 'CANCELLED', b.reason))
  }
}
