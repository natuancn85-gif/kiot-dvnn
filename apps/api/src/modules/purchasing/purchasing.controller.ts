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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiProperty,
  ApiOkResponse,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'
import { DomainError } from '@kiot/contracts'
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
  Trim,
} from '../platform'
import { CostTypesService } from './cost-types.service'
import { PurchaseOrdersService } from './purchase-orders.service'
import { PurchaseReceiptsService } from './receipts.service'
import { hidePurchasePrices, seesPurchasePrice } from './price-view'
import { PurchaseReturnsService } from './returns.service'

const MONEY = { maxScale: 0 }
const QTY = { maxScale: 4 }
const RATIO = { maxScale: 4 }

class LineDto {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiProperty({ example: '10' }) @IsDecimalString(QTY) qty!: string
  @ApiProperty({ example: '25000' }) @IsDecimalString({ maxScale: 4 }) unitPrice!: string
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Giảm giá dòng VNĐ' })
  @IsOptional()
  @IsDecimalString(MONEY)
  lineDiscount?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Giảm giá dòng % (10 = 10%)' })
  @IsOptional()
  @IsDecimalString(RATIO)
  lineDiscountRatio?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
  @ApiPropertyOptional({ type: [String], nullable: true, description: 'Serial / IMEI (CR-035)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  serials?: string[] | null
}
class CostDto {
  @ApiProperty() @IsUuidStr() costTypeId!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString(MONEY) value?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: '% trên tổng tiền hàng sau giảm giá' })
  @IsOptional()
  @IsDecimalString(RATIO)
  valueRatio?: string | null
}
class PaymentDto {
  @ApiProperty({ example: '500000' }) @IsDecimalString(MONEY) amount!: string
  @ApiProperty() @IsUuidStr() fundId!: string
  @ApiPropertyOptional({ enum: ['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'] })
  @IsOptional()
  @IsIn(['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'])
  method?: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'WALLET' | 'QR'
}
class ReceiptBody {
  @ApiProperty() @IsUuidStr() warehouseId!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() supplierId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Người nhập' })
  @IsOptional()
  @IsUuidStr()
  receivedBy?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Số hóa đơn đầu vào của NCC (vòng 6)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  supplierInvoiceNo?: string | null
  @ApiProperty({ type: [LineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => LineDto)
  lines!: LineDto[]
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Giảm giá phiếu VNĐ' })
  @IsOptional()
  @IsDecimalString(MONEY)
  discount?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Giảm giá phiếu %' })
  @IsOptional()
  @IsDecimalString(RATIO)
  discountRatio?: string | null
  @ApiPropertyOptional({ type: [CostDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CostDto)
  costs?: CostDto[]
  @ApiPropertyOptional({ type: PaymentDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => PaymentDto)
  payment?: PaymentDto | null
}
class CreateBody extends ReceiptBody {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description:
      'CR-065: phiếu đặt hàng nhập mà phiếu nhập này giao cho (số đã nhập của phiếu đặt tính theo phiếu nhập đã hoàn thành)',
  })
  @IsOptional()
  @IsUuidStr()
  purchaseOrderId?: string | null
  @ApiProperty({ enum: ['draft', 'complete'], description: 'draft = lưu tạm; complete = nhập hàng (ghi sổ)' })
  @IsIn(['draft', 'complete'])
  action!: 'draft' | 'complete'
}
class CancelBody {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason!: string
  @ApiPropertyOptional({
    description: 'true (mặc định): hủy kèm phiếu chi; false: tiền đã trả thành khoản NCC còn nợ lại mình',
  })
  @IsOptional()
  @IsBoolean()
  cancelLinkedVouchers?: boolean
}
class InfoBody {
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() receivedBy?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  supplierInvoiceNo?: string | null
}
class SalePriceItem {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Trống = bảng giá chung' })
  @IsOptional()
  @IsUuidStr()
  priceBookId?: string | null
  @ApiProperty() @IsDecimalString({ maxScale: 4 }) price!: string
}
const DATE = /^\d{4}-\d{2}-\d{2}$/
class ListQuery {
  @ApiPropertyOptional({ example: '2026-11-01' }) @IsOptional() @Matches(DATE) from?: string
  @ApiPropertyOptional({ example: '2026-11-30' }) @IsOptional() @Matches(DATE) to?: string
  @ApiPropertyOptional({ description: 'DRAFT,COMPLETED,CANCELLED (cách nhau dấu phẩy)' })
  @IsOptional()
  @Matches(/^(DRAFT|COMPLETED|CANCELLED)(,(DRAFT|COMPLETED|CANCELLED))*$/)
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional({ description: '1 hoặc nhiều NCC cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  supplierId?: string
  @ApiPropertyOptional({ description: 'Người tạo (vòng 6) — 1 hoặc nhiều' })
  @IsOptional()
  @IsUuidList()
  createdBy?: string
  @ApiPropertyOptional({ description: 'Người nhập (vòng 6) — 1 hoặc nhiều' })
  @IsOptional()
  @IsUuidList()
  receivedBy?: string
  @ApiPropertyOptional({ description: 'Số hóa đơn đầu vào (vòng 6)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  supplierInvoiceNo?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class ProductHintsQuery {
  @ApiProperty({ description: 'id hàng, cách nhau dấu phẩy' })
  @Matches(/^[0-9a-f-]{36}(,[0-9a-f-]{36}){0,49}$/i)
  ids!: string
}
class ProductHintDto {
  @ApiProperty() productId!: string
  @ApiProperty({ description: 'Tồn ở chi nhánh, theo đơn vị của hàng' }) onHand!: string
  @ApiProperty({ type: String, nullable: true, description: 'Đơn giá nhập gần nhất ở chi nhánh' })
  lastPrice!: string | null
}
class ProductHintsDto {
  @ApiProperty({ type: [ProductHintDto] }) items!: ProductHintDto[]
}
class CostTypeBody {
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(/^[A-Za-z0-9._-]{1,20}$/)
  code?: string | null
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
  @ApiProperty({
    enum: ['SUPPLIER', 'OTHER'],
    description: 'SUPPLIER = trả NCC (vào công nợ NCC); OTHER = trả bên khác',
  })
  @IsIn(['SUPPLIER', 'OTHER'])
  kind!: 'SUPPLIER' | 'OTHER'
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString(MONEY) value?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString(RATIO) valueRatio?:
    string | null
  @ApiPropertyOptional() @IsOptional() @IsBoolean() autoApply?: boolean
  @ApiPropertyOptional() @IsOptional() @IsBoolean() refundable?: boolean
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) sortOrder?: number
  @ApiPropertyOptional({ type: [String], description: 'Trống = mọi chi nhánh' })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  branchIds?: string[]
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
}

class PurchaseReturnLineDto {
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Theo phiếu nhập: dòng phiếu nhập' })
  @IsOptional()
  @IsUuidStr()
  purchaseReceiptLineId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Trả nhanh: hàng' })
  @IsOptional()
  @IsUuidStr()
  productId?: string | null
  @ApiProperty({ example: '1' }) @IsDecimalString(QTY) qty!: string
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Trống = giá nhập (theo phiếu) / giá vốn (trả nhanh)',
  })
  @IsOptional()
  @IsDecimalString({ maxScale: 4 })
  returnPrice?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
  @ApiPropertyOptional({
    type: [String],
    nullable: true,
    description:
      'Serial / IMEI trả NCC (CR-035); trả theo phiếu nhập mà bỏ trống → tự lấy serial của dòng nếu đủ',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  serials?: string[] | null
}
class SupplierPaidDto {
  @ApiProperty() @IsDecimalString(MONEY) amount!: string
  @ApiProperty() @IsUuidStr() fundId!: string
  @ApiPropertyOptional({ enum: ['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'] })
  @IsOptional()
  @IsIn(['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'])
  method?: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'WALLET' | 'QR'
}
class PurchaseReturnBody {
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Trống = trả nhanh' })
  @IsOptional()
  @IsUuidStr()
  purchaseReceiptId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() supplierId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() warehouseId?:
    string | null
  @ApiProperty({ type: [PurchaseReturnLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => PurchaseReturnLineDto)
  lines!: PurchaseReturnLineDto[]
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Chi phí nhập hoàn lại (trống = gợi ý theo tỷ lệ)',
  })
  @IsOptional()
  @IsDecimalString(MONEY)
  refundableCosts?: string | null
  @ApiPropertyOptional({ type: SupplierPaidDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => SupplierPaidDto)
  supplierPaid?: SupplierPaidDto | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class PurchaseReturnListQuery {
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^(COMPLETED|CANCELLED)(,(COMPLETED|CANCELLED))*$/)
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional({ description: '1 hoặc nhiều NCC cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  supplierId?: string
  @ApiPropertyOptional({ description: 'H10: người tạo — 1 hoặc nhiều' })
  @IsOptional()
  @IsUuidList()
  createdBy?: string
  @ApiPropertyOptional({ description: 'H10: người trả — 1 hoặc nhiều' })
  @IsOptional()
  @IsUuidList()
  returnedBy?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}

@ApiTags('purchasing')
@ApiBearerAuth()
@Controller('api/v1/purchasing')
export class PurchasingController {
  constructor(
    private readonly receipts: PurchaseReceiptsService,
    private readonly costTypes: CostTypesService,
    private readonly returns: PurchaseReturnsService,
    private readonly orders: PurchaseOrdersService,
  ) {}

  // ───────────── Trả hàng nhập (S13) ─────────────
  @Get('purchase-receipts/:id/returnable')
  @RequirePermission('purchasing.return.create')
  async returnable(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const r = await this.returns.returnable(a, id)
    if (seesPurchasePrice(a)) return r
    // CR-060: không có quyền xem giá nhập → không trả giá (null = lúc lập phiếu trả máy chủ tự lấy giá nhập của phiếu gốc).
    return {
      ...r,
      refundableCostTotal: '0',
      lines: r.lines.map((l) => ({ ...l, returnPrice: null })),
      priceHidden: true,
    }
  }

  @Post('purchase-returns/preview')
  @RequirePermission('purchasing.return.create')
  @HttpCode(200)
  async previewReturn(@CurrentAuth() a: AuthContext, @Body() b: PurchaseReturnBody) {
    return hidePurchasePrices(a, await this.returns.preview(a, b))
  }

  @Post('purchase-returns')
  @RequirePermission('purchasing.return.create')
  @ApiIdempotency()
  createReturn(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: PurchaseReturnBody) {
    return this.returns.create(a, key, b)
  }

  @Get('purchase-returns')
  @RequirePermission('purchasing.return.view')
  async listReturns(@CurrentAuth() a: AuthContext, @Query() q: PurchaseReturnListQuery) {
    return hidePurchasePrices(
      a,
      await this.returns.list(a, { ...q, limit: q.limit ? Number.parseInt(q.limit, 10) : undefined }),
    )
  }

  @Get('purchase-returns/:id')
  @RequirePermission('purchasing.return.view')
  async getReturn(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return hidePurchasePrices(a, await this.returns.get(a, id))
  }

  @Post('purchase-returns/:id/cancel')
  @RequirePermission('purchasing.return.cancel')
  @HttpCode(200)
  @ApiIdempotency()
  cancelReturn(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: CancelBody,
  ) {
    return this.returns.cancel(a, key, id, b.reason, b.cancelLinkedVouchers ?? true)
  }

  // ───────────── Phiếu nhập ─────────────
  /** Vòng 6 (KV-032): tồn + giá nhập gần nhất cho các hàng đang gợi ý (ids cách nhau dấu phẩy, tối đa 50). */
  @Get('purchase-receipts/product-hints')
  @RequirePermission('purchasing.receipt.view')
  @ApiOkResponse({ type: ProductHintsDto })
  async productHints(@CurrentAuth() a: AuthContext, @Query() q: ProductHintsQuery) {
    return hidePurchasePrices(a, await this.receipts.productHints(a, q.ids.split(',').filter(Boolean)))
  }

  @Get('purchase-receipts')
  @RequirePermission('purchasing.receipt.view')
  async list(@CurrentAuth() a: AuthContext, @Query() q: ListQuery) {
    return hidePurchasePrices(
      a,
      await this.receipts.list(a, { ...q, limit: q.limit ? Number.parseInt(q.limit, 10) : undefined }),
    )
  }

  /** Tạo phiếu tạm hoặc tạo + nhập hàng. */
  @Post('purchase-receipts')
  @RequirePermission('purchasing.receipt.create')
  @ApiIdempotency()
  async create(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Body() b: CreateBody) {
    const { action, purchaseOrderId, ...input } = b
    // CR-050: "Hoàn thành" phiếu nhập là quyền riêng (KiotViet tách Thêm mới / Hoàn thành).
    if (action === 'complete' && !a.isOwner && !a.permissions.has('purchasing.receipt.complete'))
      throw new DomainError('PERMISSION_DENIED', 'Bạn chưa được cấp quyền hoàn thành phiếu nhập hàng')
    if (!purchaseOrderId) return this.receipts.create(a, key, action, input)
    // CR-065: nhập theo phiếu đặt hàng nhập — kiểm phiếu đặt trước, gắn phiếu nhập sau khi đã ghi (gửi lại cùng khóa → gắn lại, không đổi gì).
    if (!a.isOwner && !a.permissions.has('purchasing.order.view'))
      throw new DomainError('PERMISSION_DENIED', 'Bạn chưa được cấp quyền xem phiếu đặt hàng nhập')
    await this.orders.assertReceivable(a, purchaseOrderId)
    const res = await this.receipts.create(a, key, action, input)
    await this.orders.linkReceipt(a, purchaseOrderId, res.docId)
    return res
  }

  /** Tính thử (không ghi): tổng tiền, phân bổ giảm giá / chi phí, giá nhập, giá vốn dự kiến. */
  @Post('purchase-receipts/preview')
  @RequirePermission('purchasing.receipt.create')
  @HttpCode(200)
  preview(@CurrentAuth() a: AuthContext, @Body() b: ReceiptBody) {
    return this.receipts.preview(a, b)
  }

  @Post('purchase-receipts/import-lines')
  @RequirePermission('purchasing.receipt.create')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  importLines(@CurrentAuth() a: AuthContext, @UploadedFile() file: { buffer: Buffer } | undefined) {
    if (!file) throw new DomainError('VALIDATION_FAILED', 'Chưa chọn file')
    return this.receipts.importLines(a, file.buffer)
  }

  @Get('purchase-receipts/:id')
  @RequirePermission('purchasing.receipt.view')
  async get(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return hidePurchasePrices(a, await this.receipts.get(a, id))
  }

  /** Sửa phiếu tạm. */
  @Put('purchase-receipts/:id')
  @RequirePermission('purchasing.receipt.create')
  @ApiIfMatch()
  updateDraft(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: ReceiptBody,
    @IfMatch() ifMatch: string | null,
  ) {
    return this.receipts.updateDraft(a, id, b, ifMatch)
  }

  @Post('purchase-receipts/:id/complete')
  @RequirePermission('purchasing.receipt.complete')
  @HttpCode(200)
  @ApiIdempotency()
  complete(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Param('id', UuidPipe) id: string) {
    return this.receipts.complete(a, key, id)
  }

  @Post('purchase-receipts/:id/cancel')
  @RequirePermission('purchasing.receipt.cancel')
  @HttpCode(200)
  @ApiIdempotency()
  cancel(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: CancelBody,
  ) {
    return this.receipts.cancel(a, key, id, b.reason, b.cancelLinkedVouchers ?? true)
  }

  /** Mở phiếu sửa: giữ mã, tăng phiên bản; sổ ghi đảo + ghi mới tại lúc sửa. */
  @Post('purchase-receipts/:id/replace')
  @RequirePermission('purchasing.receipt.update')
  @HttpCode(200)
  @ApiIdempotency()
  replace(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: ReceiptBody,
  ) {
    return this.receipts.replace(a, key, id, b)
  }

  @Post('purchase-receipts/:id/copy')
  @RequirePermission('purchasing.receipt.create', 'purchasing.receipt.copy')
  @ApiIdempotency()
  copy(@CurrentAuth() a: AuthContext, @IdempotencyKey() key: string, @Param('id', UuidPipe) id: string) {
    // CR-060: phiếu chép là phiếu tạm mang nguyên giá của phiếu cũ → cần quyền xem giá nhập.
    if (!seesPurchasePrice(a))
      throw new DomainError('PERMISSION_DENIED', 'Sao chép phiếu nhập cần quyền "Xem và sửa giá nhập"', {
        missing: ['purchasing.price.view'],
      })
    return this.receipts.copy(a, key, id)
  }

  @Patch('purchase-receipts/:id/info')
  @RequirePermission('purchasing.receipt.update')
  async info(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: InfoBody) {
    await this.receipts.updateInfo(a, id, b)
    return hidePurchasePrices(a, await this.receipts.get(a, id))
  }

  @Get('purchase-receipts/:id/versions')
  @RequirePermission('purchasing.receipt.view')
  async versions(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return hidePurchasePrices(a, await this.receipts.versions(a, id))
  }

  @Post('purchase-receipts/:id/update-sale-prices')
  @RequirePermission('catalog.price_book.update')
  @HttpCode(200)
  @ApiBody({ type: [SalePriceItem] })
  updateSalePrices(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body(
      new ParseArrayPipe({
        items: SalePriceItem,
        whitelist: true,
        forbidNonWhitelisted: true,
        exceptionFactory: validationExceptionFactory as never,
      }),
    )
    items: SalePriceItem[],
  ) {
    return this.receipts.updateSalePrices(a, id, items)
  }

  // ───────────── Chi phí nhập ─────────────
  @Get('cost-types')
  @RequirePermission('purchasing.receipt.view')
  async listCostTypes(@CurrentAuth() a: AuthContext, @Query('all') all?: string) {
    return {
      items: await this.costTypes.list(
        all === 'true' && a.permissions.has('purchasing.cost_type.view')
          ? {}
          : { branchId: a.branchId!, activeOnly: true },
      ),
      nextCursor: null,
    }
  }

  @Post('cost-types')
  @RequirePermission('purchasing.cost_type.create')
  async createCostType(@CurrentAuth() a: AuthContext, @Body() b: CostTypeBody) {
    return this.costTypes.get(await this.costTypes.create(a, b))
  }

  @Put('cost-types/:id')
  @RequirePermission('purchasing.cost_type.update')
  async updateCostType(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: CostTypeBody,
  ) {
    await this.costTypes.update(a, id, b)
    return this.costTypes.get(id)
  }

  @Delete('cost-types/:id')
  @RequirePermission('purchasing.cost_type.delete')
  @HttpCode(204)
  async removeCostType(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.costTypes.remove(a, id)
  }
}
