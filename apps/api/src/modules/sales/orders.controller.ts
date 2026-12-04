import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsISO8601,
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
  IsInList,
  IsUuidList,
  IsUuidStr,
  RequirePermission,
  UuidPipe,
} from '../platform'
import { OrdersService } from './orders.service'
import { SaleLineDto } from './sales.controller'

const MONEY = { maxScale: 0 }

class OrderDepositDto {
  @ApiProperty({ enum: ['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'] })
  @IsIn(['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'])
  method!: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'WALLET' | 'QR'
  @ApiProperty({ example: '100000' }) @IsDecimalString(MONEY) amount!: string
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Tài khoản nhận (không phải tiền mặt)' })
  @IsOptional()
  @IsUuidStr()
  fundId?: string | null
}

class OrderBody {
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() warehouseId?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Trống = Khách lẻ (không đặt cọc được)' })
  @IsOptional()
  @IsUuidStr()
  customerId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(/^(GENERAL|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i)
  priceBookId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() soldBy?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() saleChannelId?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Ngày giao dự kiến (ISO)' })
  @IsOptional()
  @IsISO8601()
  expectedAt?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  receiverName?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  receiverPhone?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  deliveryAddress?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiProperty({ type: [SaleLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => SaleLineDto)
  lines!: SaleLineDto[]
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString(MONEY) discount?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsDecimalString({ maxScale: 4 })
  discountRatio?: string | null
  @ApiPropertyOptional({ type: OrderDepositDto, nullable: true, description: 'Chỉ khi lập mới' })
  @IsOptional()
  @ValidateNested()
  @Type(() => OrderDepositDto)
  deposit?: OrderDepositDto | null
}

class OrderCancelBody {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason!: string
}

const DATE = /^\d{4}-\d{2}-\d{2}/
class OrderListQuery {
  @ApiPropertyOptional({
    description:
      'Một hoặc nhiều (dấu phẩy): ACTIVE / OPEN (đang xử lý), OPEN_ONLY (phiếu tạm chưa giao), DELIVERING, COMPLETED, CANCELLED',
  })
  @IsOptional()
  @Matches(
    /^(ACTIVE|OPEN|OPEN_ONLY|DELIVERING|COMPLETED|CANCELLED)(,(ACTIVE|OPEN|OPEN_ONLY|DELIVERING|COMPLETED|CANCELLED)){0,5}$/,
  )
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() customerId?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string
  @ApiPropertyOptional({ description: 'Người tạo — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  createdBy?: string
  @ApiPropertyOptional({ description: 'Người nhận đặt — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  soldBy?: string
  @ApiPropertyOptional({ description: 'Kênh bán — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  saleChannelId?: string
  @ApiPropertyOptional({ description: 'Phương thức thanh toán tiền cọc — 1 hoặc nhiều, cách dấu phẩy' })
  @IsOptional()
  @IsInList(['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'])
  method?: string
}

/** Gói 5 (CR-023): đặt hàng khách + tiền cọc. */
@ApiTags('sales')
@ApiBearerAuth()
@Controller('api/v1/sales/orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @RequirePermission('sales.order.view')
  list(@CurrentAuth() a: AuthContext, @Query() q: OrderListQuery) {
    return this.orders.list(a, q)
  }

  @Get(':id')
  @RequirePermission('sales.order.view')
  get(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.orders.get(a, id)
  }

  /** Lập phiếu đặt (+ thu cọc). id phiếu = Idempotency-Key. */
  @Post()
  @RequirePermission('sales.order.create')
  @ApiIdempotency()
  create(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: OrderBody) {
    return this.orders.create(a, key, b)
  }

  /** Sửa dòng hàng / thông tin giao khi chưa giao (không đổi khách, không đổi tiền cọc). */
  @Put(':id')
  @RequirePermission('sales.order.update')
  update(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: OrderBody) {
    return this.orders.update(a, id, b)
  }

  /** Hủy phiếu đặt chưa giao: trả lại cọc (phiếu chi đảo tại ngày hủy — QĐ-11). */
  @Post(':id/cancel')
  @RequirePermission('sales.order.cancel')
  @HttpCode(200)
  @ApiIdempotency()
  cancel(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: OrderCancelBody,
  ) {
    return this.orders.cancel(a, key, id, b.reason)
  }

  /** Kết thúc phiếu đặt đã giao một phần (cọc phải trừ hết). */
  @Post(':id/finish')
  @RequirePermission('sales.order.update')
  @HttpCode(200)
  finish(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.orders.finish(a, id)
  }
}
