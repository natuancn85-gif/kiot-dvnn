import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseArrayPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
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
  ApiIfMatch,
  type AuthContext,
  CurrentAuth,
  IdempotencyKey,
  IfMatch,
  IsDecimalString,
  IsUuidList,
  IsUuidStr,
  RequirePermission,
  UuidPipe,
  validationExceptionFactory,
} from '../platform'
import type { IssueKind } from './issue.handler'
import { NegativeAlertsService } from './negative-alerts.service'
import { IssuesService } from './issues.service'
import { SerialsService } from './serials.service'
import { StockService } from './stock.service'
import { StocktakesService } from './stocktakes.service'
import { TransfersService } from './transfers.service'

const QTY = { maxScale: 4 }
const DATE = /^\d{4}-\d{2}-\d{2}$/
const LIMIT = /^\d{1,4}$/

// ───────────── Tồn kho / thẻ kho ─────────────
class StockQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() categoryId?: string
  @ApiPropertyOptional({ description: 'Trống = cả chi nhánh đang làm việc' })
  @IsOptional()
  @IsUuidStr()
  warehouseId?: string
  @ApiPropertyOptional({ enum: ['in', 'out', 'below_min', 'above_max'] })
  @IsOptional()
  @IsIn(['in', 'out', 'below_min', 'above_max'])
  stock?: 'in' | 'out' | 'below_min' | 'above_max'
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(LIMIT) limit?: string
}
class StockHintsQuery {
  @ApiProperty({ description: 'id hàng, cách dấu phẩy (tối đa 200)' })
  @Matches(/^[0-9a-f-]{36}(,[0-9a-f-]{36}){0,199}$/i)
  ids!: string
}
class StockCardQueryDto {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() warehouseId?: string
  @ApiPropertyOptional({ description: 'ISO — từ (gồm)' }) @IsOptional() @IsString() from?: string
  @ApiPropertyOptional({ description: 'ISO — đến (không gồm)' }) @IsOptional() @IsString() to?: string
  @ApiPropertyOptional({ description: 'Loại chứng từ, cách nhau dấu phẩy: HD,TH,PN,THN,KK,XH,XD,CH' })
  @IsOptional()
  @Matches(/^[A-Z]{1,5}(,[A-Z]{1,5})*$/)
  docTypes?: string
  @ApiPropertyOptional({ enum: ['only', 'exclude'], description: 'only = chỉ dòng hủy chứng từ' })
  @IsOptional()
  @IsIn(['only', 'exclude'])
  reversals?: 'only' | 'exclude'
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(LIMIT) limit?: string
}

// ───────────── Kiểm kho ─────────────
class CountDto {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Số thực tế theo đơn vị của hàng; null = xóa số đếm; bỏ trống = chỉ thêm dòng',
  })
  @IsOptional()
  @IsDecimalString(QTY)
  actualQty?: string | null
  @ApiPropertyOptional({ enum: ['OVERWRITE', 'ADD', 'MATCH'] })
  @IsOptional()
  @IsIn(['OVERWRITE', 'ADD', 'MATCH'])
  mode?: 'OVERWRITE' | 'ADD' | 'MATCH'
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Chỉ phiếu đầu kỳ: giá vốn theo đơn vị của hàng',
  })
  @IsOptional()
  @IsDecimalString({ maxScale: 6 })
  openingUnitCost?: string | null
}
class StocktakeCreateBody {
  @ApiProperty({
    enum: ['draft', 'complete'],
    description: 'draft = phiếu tạm; complete = tạo và cân bằng kho luôn',
  })
  @IsIn(['draft', 'complete'])
  action!: 'draft' | 'complete'
  @ApiProperty() @IsUuidStr() warehouseId!: string
  @ApiPropertyOptional({ description: 'Kiểm kho đầu kỳ (nhập tồn đầu, giá vốn nhập tay)' })
  @IsOptional()
  @IsBoolean()
  isOpening?: boolean
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiPropertyOptional({ type: [CountDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => CountDto)
  lines?: CountDto[]
}
class MergeBody {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(50)
  @IsUuidStr({ each: true })
  ids!: string[]
}
class CategoryBody {
  @ApiProperty() @IsUuidStr() categoryId!: string
}
class CompleteBody {
  @ApiPropertyOptional({ description: 'Kiểm toàn bộ kho: hàng chưa có trong phiếu coi là 0' })
  @IsOptional()
  @IsBoolean()
  countAll?: boolean
  @ApiPropertyOptional({
    enum: ['ZERO', 'DROP'],
    description: 'Dòng chưa nhập thực tế: coi là 0 / bỏ khỏi phiếu',
  })
  @IsOptional()
  @IsIn(['ZERO', 'DROP'])
  blankLines?: 'ZERO' | 'DROP'
  @ApiPropertyOptional({ type: [String], description: 'Dòng vừa đếm lại: tồn lúc đếm = tồn hiện tại' })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  recountLineIds?: string[]
}
class ReasonBody {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason!: string
}
class NoteBody {
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class StocktakeListQuery {
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^(DRAFT|COMPLETED|CANCELLED)(,(DRAFT|COMPLETED|CANCELLED))*$/)
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional({ description: '1 hoặc nhiều kho' }) @IsOptional() @IsUuidList() warehouseId?: string
  @ApiPropertyOptional({ description: 'H11: người tạo — 1 hoặc nhiều' })
  @IsOptional()
  @IsUuidList()
  createdBy?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}

// ───────────── Xuất hủy / xuất dùng nội bộ ─────────────
class IssueLineDto {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiProperty({ example: '2' }) @IsDecimalString(QTY) qty!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
  @ApiPropertyOptional({ type: [String], nullable: true, description: 'Serial / IMEI xuất (CR-035)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  serials?: string[] | null
}
class IssueBody {
  @ApiProperty() @IsUuidStr() warehouseId!: string
  @ApiProperty({ description: 'Xuất hủy: lý do hủy · Xuất dùng nội bộ: loại xuất' })
  @IsUuidStr()
  categoryId!: string
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Người xuất (trống = người đăng nhập)' })
  @IsOptional()
  @IsUuidStr()
  handledBy?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Chỉ xuất dùng nội bộ: người nhận' })
  @IsOptional()
  @IsUuidStr()
  receiverUserId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Mã chứng từ liên quan, vd. CH000012' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  relatedDocCode?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiProperty({ type: [IssueLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => IssueLineDto)
  lines!: IssueLineDto[]
}
class IssueCreateBody extends IssueBody {
  @ApiProperty({ enum: ['draft', 'complete'] })
  @IsIn(['draft', 'complete'])
  action!: 'draft' | 'complete'
}
class IssueInfoBody {
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() handledBy?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() receiverUserId?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Chỉ xuất dùng nội bộ: đổi loại xuất' })
  @IsOptional()
  @IsUuidStr()
  categoryId?: string | null
}
class IssueListQuery {
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^(DRAFT|COMPLETED|CANCELLED)(,(DRAFT|COMPLETED|CANCELLED))*$/)
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional({ description: 'Lý do / loại xuất — 1 hoặc nhiều' })
  @IsOptional()
  @IsUuidList()
  categoryId?: string
  @ApiPropertyOptional({ description: 'H11: người tạo — 1 hoặc nhiều' })
  @IsOptional()
  @IsUuidList()
  createdBy?: string
  @ApiPropertyOptional({ description: 'H11: người xuất — 1 hoặc nhiều' })
  @IsOptional()
  @IsUuidList()
  handledBy?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class CategoryNameBody {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
}

// ───────────── Serial / IMEI (CR-035) ─────────────
class SerialListQuery {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiPropertyOptional({
    enum: ['IN_STOCK', 'IN_TRANSIT', 'SOLD', 'RETURNED_TO_SUPPLIER', 'DISPOSED', 'LOST'],
  })
  @IsOptional()
  @IsIn(['IN_STOCK', 'IN_TRANSIT', 'SOLD', 'RETURNED_TO_SUPPLIER', 'DISPOSED', 'LOST'])
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string
}
class SerialDeclareBody {
  @ApiProperty() @IsUuidStr() warehouseId!: string
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  serials!: string[]
}

// ───────────── Chuyển hàng ─────────────
class TransferLineDto {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiProperty({ example: '4' }) @IsDecimalString(QTY) qty!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
  @ApiPropertyOptional({ type: [String], nullable: true, description: 'Serial / IMEI gửi đi (CR-035)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  serials?: string[] | null
}
class TransferBody {
  @ApiProperty() @IsUuidStr() fromWarehouseId!: string
  @ApiProperty({ description: 'Kho nhận (chi nhánh khác hoặc kho khác cùng chi nhánh)' })
  @IsUuidStr()
  toWarehouseId!: string
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Mã chứng từ liên quan, vd. phiếu chuyển bị lệch',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  relatedDocCode?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiProperty({ type: [TransferLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => TransferLineDto)
  lines!: TransferLineDto[]
}
class TransferCreateBody extends TransferBody {
  @ApiProperty({ enum: ['draft', 'send'], description: 'draft = phiếu tạm; send = gửi luôn (Đang chuyển)' })
  @IsIn(['draft', 'send'])
  action!: 'draft' | 'send'
}
class ReceiveBody {
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class DiscrepancyBody {
  @ApiProperty({ description: 'Bắt buộc: thiếu / thừa / hỏng hàng gì' })
  @IsString()
  @MaxLength(2000)
  note!: string
  @ApiPropertyOptional({ type: [String], description: 'Đường dẫn ảnh' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  images?: string[]
}
class ResolveBody {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(2000) resolutionNote!: string
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Mã chứng từ xử lý (phiếu chuyển mới, xuất hủy…)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  relatedDocCode?: string | null
}
class TransferListQuery {
  @ApiPropertyOptional({ enum: ['out', 'in', 'all'] }) @IsOptional() @IsIn(['out', 'in', 'all']) direction?:
    'out' | 'in' | 'all'
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^(DRAFT|IN_TRANSIT|RECEIVED|CANCELLED)(,(DRAFT|IN_TRANSIT|RECEIVED|CANCELLED))*$/)
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  discrepancy?: string
  @ApiPropertyOptional({ description: 'H11: người tạo — 1 hoặc nhiều' })
  @IsOptional()
  @IsUuidList()
  createdBy?: string
  @ApiPropertyOptional({
    enum: ['sent', 'received'],
    description: 'H11: lọc ngày theo ngày chuyển / ngày nhận',
  })
  @IsOptional()
  @IsIn(['sent', 'received'])
  dateBy?: 'sent' | 'received'
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}

const lim = (v?: string) => (v ? Number.parseInt(v, 10) : undefined)
const countsPipe = new ParseArrayPipe({
  items: CountDto,
  whitelist: true,
  forbidNonWhitelisted: true,
  exceptionFactory: validationExceptionFactory as never,
})

class NegAlertQuery {
  @ApiPropertyOptional({ enum: ['NEW', 'RECOVERED', 'RESOLVED'] })
  @IsOptional()
  @IsIn(['NEW', 'RECOVERED', 'RESOLVED'])
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class NegAlertResolveBody {
  @ApiProperty({ description: 'Cách xử lý (đã kiểm lại, nhập bổ sung…)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  note!: string
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Loại chứng từ liên quan (PN, KK, CH…)' })
  @IsOptional()
  @Matches(/^[A-Z]{2,4}$/)
  relatedDocType?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() relatedDocId?:
    string | null
}

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('api/v1/inventory')
export class InventoryController {
  constructor(
    private readonly stock: StockService,
    private readonly stocktakes: StocktakesService,
    private readonly issues: IssuesService,
    private readonly transfers: TransfersService,
    private readonly negAlerts: NegativeAlertsService,
    private readonly serials: SerialsService,
  ) {}

  // ───────────── Serial / IMEI (CR-035) ─────────────
  @Get('serials')
  @RequirePermission('catalog.product.view')
  serialList(@CurrentAuth() a: AuthContext, @Query() q: SerialListQuery) {
    return this.serials.list(a, q)
  }

  /** Khai báo serial cho hàng đang tồn (không ghi sổ kho). */
  @Post('serials/declare')
  @RequirePermission('catalog.product.update')
  @HttpCode(200)
  serialDeclare(@CurrentAuth() a: AuthContext, @Body() b: SerialDeclareBody) {
    return this.serials.declare(a, b)
  }

  // ───────────── Cảnh báo bán âm kho (S19) ─────────────
  @Get('negative-alerts')
  @RequirePermission('inventory.negative_alert.view')
  negativeAlerts(@CurrentAuth() a: AuthContext, @Query() q: NegAlertQuery) {
    return this.negAlerts.list(a, {
      status: q.status,
      cursor: q.cursor,
      ...(q.limit ? { limit: Number.parseInt(q.limit, 10) } : {}),
    })
  }

  @Post('negative-alerts/:id/resolve')
  @RequirePermission('inventory.negative_alert.resolve')
  @HttpCode(200)
  resolveNegativeAlert(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: NegAlertResolveBody,
  ) {
    return this.negAlerts.resolve(a, id, b)
  }

  // ───────────── Chuyển hàng ─────────────
  @Get('transfers')
  @RequirePermission('inventory.transfer.view')
  listTransfers(@CurrentAuth() a: AuthContext, @Query() q: TransferListQuery) {
    return this.transfers.list(a, {
      ...q,
      limit: lim(q.limit),
      discrepancy: q.discrepancy === undefined ? undefined : q.discrepancy === 'true',
    })
  }
  @Get('transfers/targets')
  @RequirePermission('inventory.transfer.view')
  transferTargets(@CurrentAuth() a: AuthContext) {
    return this.transfers.targets(a)
  }
  @Get('transfers/pending')
  @RequirePermission('inventory.transfer.view')
  pendingTransfers(@CurrentAuth() a: AuthContext) {
    return this.transfers.pending(a)
  }
  @Post('transfers')
  @RequirePermission('inventory.transfer.create')
  @ApiIdempotency()
  createTransfer(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Body() b: TransferCreateBody,
  ) {
    const { action, ...input } = b
    return this.transfers.create(a, key, action, input)
  }
  @Get('transfers/:id')
  @RequirePermission('inventory.transfer.view')
  getTransfer(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.transfers.get(a, id)
  }
  @Put('transfers/:id')
  @RequirePermission('inventory.transfer.update')
  @ApiIfMatch()
  updateTransfer(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: TransferBody,
    @IfMatch() ifMatch: string | null,
  ) {
    return this.transfers.updateDraft(a, id, b, ifMatch)
  }
  /** Gửi phiếu tạm (= hoàn thành: Đang chuyển). */
  @Post('transfers/:id/complete')
  @RequirePermission('inventory.transfer.create')
  @HttpCode(200)
  @ApiIdempotency()
  sendTransfer(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
  ) {
    return this.transfers.send(a, key, id)
  }
  @Post('transfers/:id/receive')
  @RequirePermission('inventory.transfer.receive')
  @HttpCode(200)
  @ApiIdempotency()
  receiveTransfer(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: ReceiveBody,
  ) {
    return this.transfers.receive(a, key, id, b)
  }
  @Post('transfers/:id/cancel')
  @RequirePermission('inventory.transfer.cancel')
  @HttpCode(200)
  @ApiIdempotency()
  cancelTransfer(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: ReasonBody,
  ) {
    return this.transfers.cancel(a, key, id, b.reason)
  }
  @Post('transfers/:id/copy')
  @RequirePermission('inventory.transfer.create', 'inventory.transfer.copy')
  @ApiIdempotency()
  copyTransfer(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
  ) {
    return this.transfers.copy(a, key, id)
  }
  @Post('transfers/:id/discrepancies')
  @RequirePermission('inventory.transfer.receive')
  @HttpCode(200)
  reportDiscrepancy(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: DiscrepancyBody,
  ) {
    return this.transfers.reportDiscrepancy(a, id, b)
  }
  /** Gỡ / đóng báo lệch: quyền xử lý báo lệch, hoặc chi nhánh nhận (kiểm lại thấy đúng). */
  @Post('transfers/:id/discrepancies/:did/resolve')
  @RequirePermission('inventory.transfer.view')
  @HttpCode(200)
  resolveDiscrepancy(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Param('did', UuidPipe) did: string,
    @Body() b: ResolveBody,
  ) {
    return this.transfers.resolveDiscrepancy(a, id, did, b)
  }

  // ───────────── Tồn kho / thẻ kho ─────────────
  @Get('stock')
  @RequirePermission('inventory.stock.view')
  stockList(@CurrentAuth() a: AuthContext, @Query() q: StockQueryDto) {
    return this.stock.list(a, q)
  }

  /** H11: tồn + giá vốn (theo quyền) của vài hàng ở chi nhánh đang làm — dòng phiếu xuất hủy / nội bộ, bảng giá. */
  @Get('stock-hints')
  @RequirePermission('catalog.product.view')
  stockHints(@CurrentAuth() a: AuthContext, @Query() q: StockHintsQuery) {
    return this.stock.hints(a, q.ids.split(',').filter(Boolean))
  }

  @Get('stock-card')
  @RequirePermission('catalog.product.view', 'inventory.stock.view') // CR-061: thẻ kho cần quyền "Tồn kho"
  stockCard(@CurrentAuth() a: AuthContext, @Query() q: StockCardQueryDto) {
    return this.stock.stockCard(a, q)
  }

  @Get('stock/:productId')
  @RequirePermission('inventory.stock.view')
  stockOf(@CurrentAuth() a: AuthContext, @Param('productId', UuidPipe) id: string) {
    return this.stock.breakdown(a, id)
  }

  // ───────────── Kiểm kho ─────────────
  @Get('stocktakes')
  @RequirePermission('inventory.stocktake.view')
  listStocktakes(@CurrentAuth() a: AuthContext, @Query() q: StocktakeListQuery) {
    return this.stocktakes.list(a, { ...q, limit: lim(q.limit) })
  }

  @Post('stocktakes')
  @RequirePermission('inventory.stocktake.create')
  @ApiIdempotency()
  createStocktake(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Body() b: StocktakeCreateBody,
  ) {
    const { action, ...input } = b
    return this.stocktakes.create(a, key, action, input)
  }

  @Post('stocktakes/merge')
  @RequirePermission('inventory.stocktake.merge')
  @ApiIdempotency()
  mergeStocktakes(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: MergeBody) {
    return this.stocktakes.merge(a, key, b.ids)
  }

  @Get('stocktakes/:id')
  @RequirePermission('inventory.stocktake.view')
  getStocktake(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.stocktakes.get(a, id)
  }

  /** Ghi số đếm: OVERWRITE (ghi đè, lấy lại tồn lúc đếm) · ADD (cộng thêm) · MATCH (khớp số phần mềm). */
  @Put('stocktakes/:id/lines')
  @RequirePermission('inventory.stocktake.update')
  @ApiBody({ type: [CountDto] })
  updateStocktakeLines(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body(countsPipe) items: CountDto[],
  ) {
    return this.stocktakes.updateLines(a, id, items)
  }

  @Delete('stocktakes/:id/lines/:productId')
  @RequirePermission('inventory.stocktake.update')
  removeStocktakeLine(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Param('productId', UuidPipe) productId: string,
  ) {
    return this.stocktakes.removeLine(a, id, productId)
  }

  @Post('stocktakes/:id/add-category')
  @RequirePermission('inventory.stocktake.update')
  @HttpCode(200)
  addStocktakeCategory(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: CategoryBody,
  ) {
    return this.stocktakes.addCategory(a, id, b.categoryId)
  }

  @Get('stocktakes/:id/interleaved')
  @RequirePermission('inventory.stocktake.view')
  interleaved(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.stocktakes.interleaved(a, id)
  }

  @Post('stocktakes/:id/complete')
  @RequirePermission('inventory.stocktake.complete')
  @HttpCode(200)
  @ApiIdempotency()
  completeStocktake(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: CompleteBody,
  ) {
    return this.stocktakes.complete(a, key, id, b)
  }

  @Post('stocktakes/:id/cancel')
  @RequirePermission('inventory.stocktake.cancel')
  @HttpCode(200)
  @ApiIdempotency()
  cancelStocktake(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: ReasonBody,
  ) {
    return this.stocktakes.cancel(a, key, id, b.reason)
  }

  @Post('stocktakes/:id/copy')
  @RequirePermission('inventory.stocktake.create', 'inventory.stocktake.copy')
  @ApiIdempotency()
  copyStocktake(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
  ) {
    return this.stocktakes.copy(a, key, id)
  }

  @Patch('stocktakes/:id/info')
  @RequirePermission('inventory.stocktake.update')
  stocktakeInfo(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: NoteBody) {
    return this.stocktakes.updateInfo(a, id, b)
  }

  // ───────────── Xuất hủy ─────────────
  @Get('disposals')
  @RequirePermission('inventory.disposal.view')
  listDisposals(@CurrentAuth() a: AuthContext, @Query() q: IssueListQuery) {
    return this.issues.list(a, 'XH', { ...q, limit: lim(q.limit) })
  }
  @Post('disposals')
  @RequirePermission('inventory.disposal.create')
  @ApiIdempotency()
  createDisposal(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: IssueCreateBody) {
    return this.createIssue('XH', a, key, b)
  }
  @Get('disposals/:id')
  @RequirePermission('inventory.disposal.view')
  getDisposal(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.issues.get(a, 'XH', id)
  }
  @Put('disposals/:id')
  @RequirePermission('inventory.disposal.create')
  @ApiIfMatch()
  updateDisposal(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: IssueBody,
    @IfMatch() ifMatch: string | null,
  ) {
    return this.issues.updateDraft(a, 'XH', id, b, ifMatch)
  }
  @Post('disposals/:id/complete')
  @RequirePermission('inventory.disposal.approve')
  @HttpCode(200)
  @ApiIdempotency()
  completeDisposal(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
  ) {
    return this.issues.complete(a, 'XH', key, id)
  }
  @Post('disposals/:id/cancel')
  @RequirePermission('inventory.disposal.cancel')
  @HttpCode(200)
  @ApiIdempotency()
  cancelDisposal(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: ReasonBody,
  ) {
    return this.issues.cancel(a, 'XH', key, id, b.reason)
  }
  @Post('disposals/:id/copy')
  @RequirePermission('inventory.disposal.create')
  @ApiIdempotency()
  copyDisposal(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
  ) {
    return this.issues.copy(a, 'XH', key, id)
  }
  @Patch('disposals/:id/info')
  @RequirePermission('inventory.disposal.update')
  disposalInfo(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: IssueInfoBody) {
    return this.issues.updateInfo(a, 'XH', id, b)
  }

  // ───────────── Xuất dùng nội bộ ─────────────
  @Get('internal-issues')
  @RequirePermission('inventory.internal_issue.view')
  listInternal(@CurrentAuth() a: AuthContext, @Query() q: IssueListQuery) {
    return this.issues.list(a, 'XD', { ...q, limit: lim(q.limit) })
  }
  @Post('internal-issues')
  @RequirePermission('inventory.internal_issue.create')
  @ApiIdempotency()
  createInternal(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: IssueCreateBody) {
    return this.createIssue('XD', a, key, b)
  }
  @Get('internal-issues/:id')
  @RequirePermission('inventory.internal_issue.view')
  getInternal(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.issues.get(a, 'XD', id)
  }
  @Put('internal-issues/:id')
  @RequirePermission('inventory.internal_issue.create')
  @ApiIfMatch()
  updateInternal(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: IssueBody,
    @IfMatch() ifMatch: string | null,
  ) {
    return this.issues.updateDraft(a, 'XD', id, b, ifMatch)
  }
  @Post('internal-issues/:id/complete')
  @RequirePermission('inventory.internal_issue.approve')
  @HttpCode(200)
  @ApiIdempotency()
  completeInternal(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
  ) {
    return this.issues.complete(a, 'XD', key, id)
  }
  @Post('internal-issues/:id/cancel')
  @RequirePermission('inventory.internal_issue.cancel')
  @HttpCode(200)
  @ApiIdempotency()
  cancelInternal(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: ReasonBody,
  ) {
    return this.issues.cancel(a, 'XD', key, id, b.reason)
  }
  @Post('internal-issues/:id/copy')
  @RequirePermission('inventory.internal_issue.create')
  @ApiIdempotency()
  copyInternal(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
  ) {
    return this.issues.copy(a, 'XD', key, id)
  }
  @Patch('internal-issues/:id/info')
  @RequirePermission('inventory.internal_issue.update')
  internalInfo(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: IssueInfoBody) {
    return this.issues.updateInfo(a, 'XD', id, b)
  }

  // ───────────── Danh mục ─────────────
  /** Người dùng chi nhánh — chọn người xuất / người nhận (không cần quyền quản lý người dùng). */
  @Get('branch-users')
  @RequirePermission('catalog.product.view')
  branchUsers(@CurrentAuth() a: AuthContext) {
    return this.issues.branchUsers(a)
  }

  @Get('disposal-reasons')
  @RequirePermission('inventory.disposal.view')
  reasons(@CurrentAuth() a: AuthContext) {
    return this.issues.categories(a, 'XH')
  }
  @Post('disposal-reasons')
  @RequirePermission('inventory.disposal.update')
  addReason(@CurrentAuth() a: AuthContext, @Body() b: CategoryNameBody) {
    return this.issues.saveCategory(a, 'XH', null, b.name)
  }
  @Put('disposal-reasons/:id')
  @RequirePermission('inventory.disposal.update')
  renameReason(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: CategoryNameBody,
  ) {
    return this.issues.saveCategory(a, 'XH', id, b.name)
  }
  @Get('internal-issue-types')
  @RequirePermission('inventory.internal_issue.view')
  issueTypes(@CurrentAuth() a: AuthContext) {
    return this.issues.categories(a, 'XD')
  }
  @Post('internal-issue-types')
  @RequirePermission('inventory.internal_issue.update')
  addIssueType(@CurrentAuth() a: AuthContext, @Body() b: CategoryNameBody) {
    return this.issues.saveCategory(a, 'XD', null, b.name)
  }
  @Put('internal-issue-types/:id')
  @RequirePermission('inventory.internal_issue.update')
  renameIssueType(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: CategoryNameBody,
  ) {
    return this.issues.saveCategory(a, 'XD', id, b.name)
  }

  private createIssue(k: IssueKind, a: AuthContext, key: string, b: IssueCreateBody) {
    const { action, ...input } = b
    return this.issues.create(a, k, key, action, input)
  }
}
