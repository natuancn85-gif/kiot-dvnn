import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger'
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
import { StockQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import {
  type AuthContext,
  CurrentAuth,
  IsDecimalString,
  IsInList,
  IsUuidList,
  IsUuidStr,
  PermissionService,
  Public,
  RequirePermission,
  UuidPipe,
  Trim,
} from '../platform'
import { CatalogQuery } from './catalog.query'
import { allowedCategoryIds, inGroups } from './product-group-scope'
import { ProductImportExportService } from './import-export.service'
import { PriceBookUpdater } from './price-updater'
import { ProductsService } from './products.service'

/** Thư mục lưu ảnh hàng (biến môi trường ANH_DIR; chạy thật gắn ổ ngoài — infra/compose.yml). */
const anhDir = () => resolve(process.env.ANH_DIR ?? join(process.cwd(), 'data', 'anh'))
const IMG_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const IMG_NAME = /^[0-9a-f-]{36}\.(jpg|png|webp)$/
/** CR-044: loại ảnh theo NỘI DUNG tệp (byte đầu), không tin loại trình duyệt khai. */
export function sniffImage(b: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'png'
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP')
    return 'webp'
  return null
}
class ImageUrlBody {
  @ApiProperty({ type: String, nullable: true, description: 'https://… hoặc trống để bỏ ảnh' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Matches(/^(https:\/\/|\/api\/v1\/catalog\/anh\/)\S+$/, {
    message: 'Đường dẫn ảnh phải bắt đầu bằng https://',
  })
  imageUrl!: string | null
}

class AttributeDto {
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(50) name!: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) value!: string
}
class UnitDtoIn {
  @ApiPropertyOptional({ description: 'Có = sửa đơn vị cũ' }) @IsOptional() @IsUuidStr() id?: string
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(30) unitName!: string
  @ApiProperty({ example: '24' }) @IsDecimalString() conversionValue!: string
  @ApiProperty({ example: '110000' }) @IsDecimalString() basePrice!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(32) barcode?:
    string | null
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) code?: string
}
class ComboComponentIn {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiProperty({ example: '2' }) @IsDecimalString({ maxScale: 4 }) quantity!: string
}
class ProductDtoIn {
  @ApiPropertyOptional({ description: 'Để trống = tự sinh SP000001' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9._-]{1,40}$/)
  code?: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(32) barcode?:
    string | null
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(250) name!: string
  @ApiPropertyOptional({ enum: ['GOODS', 'SERVICE', 'COMBO'] })
  @IsOptional()
  @IsIn(['GOODS', 'SERVICE', 'COMBO'])
  type?: 'GOODS' | 'SERVICE' | 'COMBO'
  @ApiProperty() @IsUuidStr() categoryId!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() brandId?: string | null
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Hàng cùng loại (biến thể)' })
  @IsOptional()
  @IsUuidStr()
  masterProductId?: string | null
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) unitName?: string
  @ApiProperty({ example: '5000' }) @IsDecimalString() basePrice!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString() weight?:
    string | null
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowsSale?: boolean
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isRewardPoint?: boolean
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isLotTracked?: boolean
  @ApiPropertyOptional() @IsOptional() @IsBoolean() lotRequired?: boolean
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isSerialTracked?: boolean
  @ApiPropertyOptional() @IsOptional() @IsBoolean() serialRequired?: boolean
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString() vatRateSale?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString() vatRatePurchase?:
    string | null
  @ApiPropertyOptional({ enum: ['RATE', 'KCT', 'KKKNT'], nullable: true })
  @IsOptional()
  @IsIn(['RATE', 'KCT', 'KKKNT'])
  vatCategorySale?: 'RATE' | 'KCT' | 'KKKNT' | null
  @ApiPropertyOptional() @IsOptional() @IsBoolean() applyTaxReduction?: boolean
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString() minQty?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsDecimalString() maxQty?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null
  @ApiPropertyOptional({ type: [AttributeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AttributeDto)
  attributes?: AttributeDto[]
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  barcodes?: string[]
  @ApiPropertyOptional({ type: [UnitDtoIn] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => UnitDtoIn)
  units?: UnitDtoIn[]
  @ApiPropertyOptional({ type: [String], description: 'Vị trí ở chi nhánh đang làm việc' })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  shelfIds?: string[]
  @ApiPropertyOptional({ type: [ComboComponentIn], description: 'Gói 4: thành phần combo (type = COMBO)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ComboComponentIn)
  components?: ComboComponentIn[]
}
class SetCategoryDto {
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMaxSize(1000) @IsUuidStr({ each: true }) ids!: string[]
  @ApiProperty() @IsUuidStr() categoryId!: string
}

class SetBrandDto {
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMaxSize(1000) @IsUuidStr({ each: true }) ids!: string[]
  @ApiPropertyOptional({ type: String, nullable: true, description: 'null = bỏ thương hiệu' })
  @IsOptional()
  @IsUuidStr()
  brandId?: string | null
}

class BranchIdsDto {
  @ApiPropertyOptional({ type: [String], description: 'Bỏ trống = toàn hệ thống' })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  branchIds?: string[]
}
class ProductQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional({ description: 'Nhóm hàng (gồm nhóm con) — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  categoryId?: string
  @ApiPropertyOptional({ description: 'Thương hiệu — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  brandId?: string
  @ApiPropertyOptional({ description: 'Loại hàng — 1 hoặc nhiều: GOODS, SERVICE, COMBO' })
  @IsOptional()
  @IsInList(['GOODS', 'SERVICE', 'COMBO'])
  type?: string
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'ALL'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE', 'ALL'])
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() warehouseId?: string
  @ApiPropertyOptional({ enum: ['in', 'out', 'below_min', 'above_max'] })
  @IsOptional()
  @IsIn(['in', 'out', 'below_min', 'above_max'])
  stock?: 'in' | 'out' | 'below_min' | 'above_max'
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) includeUnits?: string
  @ApiPropertyOptional({ description: 'Hàng đã nhập từ NCC này (vòng 5) — 1 hoặc nhiều id' })
  @IsOptional()
  @IsUuidList()
  supplierId?: string
  @ApiPropertyOptional({ description: 'Vị trí (kệ) ở chi nhánh đang làm — 1 hoặc nhiều id' })
  @IsOptional()
  @IsUuidList()
  shelfId?: string
  @ApiPropertyOptional({ description: 'Tạo từ ngày (YYYY-MM-DD)' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  createdFrom?: string
  @ApiPropertyOptional({ description: 'Tạo đến ngày (YYYY-MM-DD)' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  createdTo?: string
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) allowsSale?: string
  @ApiPropertyOptional({
    description:
      'KV-057: true = chỉ hàng đang kinh doanh ở chi nhánh đang làm; false = chỉ hàng ngừng kinh doanh ở chi nhánh này',
  })
  @IsOptional()
  @IsIn(['true', 'false'])
  branchBusiness?: string
  @ApiPropertyOptional({ description: 'KV-057: thuộc tính — `giá trị` hoặc `tên:giá trị`' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  attribute?: string
  @ApiPropertyOptional({
    enum: ['code', '-code', 'name', '-name', 'price', '-price', 'created', '-created'],
    description: 'Sắp xếp (vòng 5); tiền tố - = giảm dần',
  })
  @IsOptional()
  @IsIn(['code', '-code', 'name', '-name', 'price', '-price', 'created', '-created'])
  sort?: string
  @ApiPropertyOptional({ description: 'true: trả tổng số hàng theo bộ lọc ở trang đầu' })
  @IsOptional()
  @IsIn(['true', 'false'])
  withTotal?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class StockCardQuery {
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() warehouseId?: string
  @ApiPropertyOptional() @IsOptional() @IsString() from?: string
  @ApiPropertyOptional() @IsOptional() @IsString() to?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class LookupQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() code?: string
  @ApiPropertyOptional() @IsOptional() @IsString() barcode?: string
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
}
class ImportQuery {
  @ApiPropertyOptional({ enum: ['STOP', 'REPLACE_NAME'] })
  @IsOptional()
  @IsIn(['STOP', 'REPLACE_NAME'])
  duplicate?: 'STOP' | 'REPLACE_NAME'
  @ApiPropertyOptional({
    enum: ['true', 'false'],
    description: 'false = hàng đã có giữ mô tả cũ (mặc định true)',
  })
  @IsOptional()
  @IsIn(['true', 'false'])
  updateDescription?: 'true' | 'false'
}
class ExportQuery {
  @ApiPropertyOptional({ description: 'id cách nhau bởi dấu phẩy; trống = tất cả' })
  @IsOptional()
  @IsString()
  ids?: string
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

@ApiTags('catalog/products')
@ApiBearerAuth()
@Controller('api/v1/catalog')
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly io: ProductImportExportService,
    private readonly updater: PriceBookUpdater,
    private readonly perms: PermissionService,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  @Get('products')
  @RequirePermission('catalog.product.view')
  list(@CurrentAuth() a: AuthContext, @Query() q: ProductQuery) {
    return this.products.list(a, {
      ...q,
      includeUnits: q.includeUnits === 'true',
      allowsSale: q.allowsSale === undefined ? undefined : q.allowsSale === 'true',
      branchBusiness: q.branchBusiness === undefined ? undefined : q.branchBusiness === 'true',
      withTotal: q.withTotal === 'true',
    })
  }

  @Get('products/import-template')
  @RequirePermission('catalog.product.import')
  async template() {
    return new StreamableFile(await this.io.template(), {
      type: XLSX,
      disposition: 'attachment; filename="mau-hang-hoa.xlsx"',
    })
  }

  @Get('products/export')
  @RequirePermission('catalog.product.export')
  async export(@CurrentAuth() a: AuthContext, @Query() q: ExportQuery) {
    const ids = q.ids?.split(',').filter(Boolean)
    // CR-058 (PR6): xuất Excel cũng chỉ gồm hàng thuộc nhóm hàng được xem.
    return new StreamableFile(await this.io.export(ids, await allowedCategoryIds(this.pool, a)), {
      type: XLSX,
      disposition: 'attachment; filename="hang-hoa.xlsx"',
    })
  }

  /** Import Excel (1 giao dịch — có lỗi thì không ghi dòng nào). */
  @Post('products/import')
  @RequirePermission('catalog.product.import')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  importFile(
    @CurrentAuth() a: AuthContext,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Query() q: ImportQuery,
  ) {
    if (!file) throw new DomainError('VALIDATION_FAILED', 'Chưa chọn file')
    return this.io.import(a, file.buffer, q.duplicate ?? 'STOP', {
      updateDescription: q.updateDescription !== 'false',
    })
  }

  @Get('products/:id')
  @RequirePermission('catalog.product.view')
  async get(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const p = await this.products.get(id, a)
    if (!inGroups(await allowedCategoryIds(this.pool, a), p.categoryId))
      throw new DomainError('PERMISSION_DENIED', 'Hàng thuộc nhóm hàng bạn không được xem')
    return p
  }

  @Post('products')
  @RequirePermission('catalog.product.create')
  async create(@CurrentAuth() a: AuthContext, @Body() b: ProductDtoIn) {
    const id = await withTx(this.pool, (tx) => this.products.create(tx, a, b))
    this.updater.kick()
    return this.products.get(id, a)
  }

  @Put('products/:id')
  @RequirePermission('catalog.product.update')
  async update(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: ProductDtoIn) {
    await withTx(this.pool, (tx) => this.products.update(tx, a, id, b))
    this.updater.kick()
    return this.products.get(id, a)
  }

  private async assertBranches(a: AuthContext, ids?: string[]) {
    if (a.isOwner || !ids) return
    for (const b of ids) {
      const acc = await this.perms.branchAccess(this.pool, a.userId, b, false)
      if (!acc.permissions.has('catalog.product.update'))
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không có quyền ở chi nhánh này', { branchId: b })
    }
  }

  /** KV-041: đổi nhóm hàng hàng loạt (chọn nhiều hàng trong danh sách). */
  @Post('products/set-category')
  @RequirePermission('catalog.product.update')
  @HttpCode(200)
  async setCategory(@CurrentAuth() a: AuthContext, @Body() b: SetCategoryDto) {
    const n = await withTx(this.pool, (tx) => this.products.setCategory(tx, a, b.ids, b.categoryId))
    this.updater.kick()
    return { updated: n }
  }

  /** CR-056: đổi / bỏ thương hiệu hàng loạt (chọn nhiều hàng trong danh sách). */
  @Post('products/set-brand')
  @RequirePermission('catalog.product.update')
  @HttpCode(200)
  async setBrand(@CurrentAuth() a: AuthContext, @Body() b: SetBrandDto) {
    const n = await withTx(this.pool, (tx) => this.products.setBrand(tx, a, b.ids, b.brandId ?? null))
    this.updater.kick()
    return { updated: n }
  }

  @Post('products/:id/deactivate')
  @RequirePermission('catalog.product.update')
  @HttpCode(200)
  async deactivate(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: BranchIdsDto,
  ) {
    await this.assertBranches(a, b.branchIds)
    await withTx(this.pool, (tx) => this.products.setActive(tx, a, id, false, b.branchIds))
    return this.products.get(id, a)
  }

  /** Gói 1: ảnh đại diện bằng liên kết (vd. ảnh chuyển từ KiotViet) hoặc bỏ ảnh. */
  @Put('products/:id/image')
  @RequirePermission('catalog.product.update')
  async setImage(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: ImageUrlBody) {
    await withTx(this.pool, (tx) => this.products.setImage(tx, a, id, b.imageUrl || null))
    this.updater.kick()
    return this.products.get(id, a)
  }

  /** Gói 1: tải ảnh lên (JPG / PNG / WebP ≤ 2 MB) — lưu ở ANH_DIR, phục vụ qua GET /catalog/anh/:name. */
  @Post('products/:id/image')
  @RequirePermission('catalog.product.update')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  async uploadImage(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @UploadedFile() file: { buffer: Buffer; mimetype: string } | undefined,
  ) {
    if (!file) throw new DomainError('VALIDATION_FAILED', 'Chưa chọn ảnh')
    const ext = IMG_EXT[file.mimetype] && sniffImage(file.buffer)
    if (!ext)
      throw new DomainError('VALIDATION_FAILED', 'Chỉ nhận ảnh JPG, PNG hoặc WebP (tệp không phải ảnh)')
    const name = `${randomUUID()}.${ext}`
    await mkdir(anhDir(), { recursive: true })
    await writeFile(join(anhDir(), name), file.buffer)
    await withTx(this.pool, (tx) => this.products.setImage(tx, a, id, `/api/v1/catalog/anh/${name}`))
    this.updater.kick()
    return this.products.get(id, a)
  }

  /** Ảnh hàng — công khai (thẻ <img> không gửi token); tên ngẫu nhiên, không lộ dữ liệu khác. */
  @Public()
  @Get('anh/:name')
  async image(@Param('name') name: string) {
    if (!IMG_NAME.test(name)) throw new DomainError('NOT_FOUND', 'Không có ảnh')
    const path = join(anhDir(), name)
    try {
      await stat(path)
    } catch {
      throw new DomainError('NOT_FOUND', 'Không có ảnh')
    }
    const ext = name.split('.').pop()!
    return new StreamableFile(createReadStream(path), {
      type: ext === 'jpg' ? 'image/jpeg' : `image/${ext}`,
    })
  }

  @Post('products/:id/activate')
  @RequirePermission('catalog.product.update')
  @HttpCode(200)
  async activate(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: BranchIdsDto) {
    await this.assertBranches(a, b.branchIds)
    await withTx(this.pool, (tx) => this.products.setActive(tx, a, id, true, b.branchIds))
    return this.products.get(id, a)
  }

  @Delete('products/:id')
  @RequirePermission('catalog.product.delete')
  @HttpCode(204)
  async remove(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await withTx(this.pool, (tx) => this.products.remove(tx, a, id))
  }

  /** Tồn theo kho của các chi nhánh người dùng được làm việc (đơn vị cơ bản). */
  /** CR-058 (PR6): tồn / thẻ kho của hàng ngoài nhóm hàng được xem → chặn như trang chi tiết. */
  private async assertGroup(a: AuthContext, categoryId: string | null | undefined) {
    if (!inGroups(await allowedCategoryIds(this.pool, a), categoryId))
      throw new DomainError('PERMISSION_DENIED', 'Hàng thuộc nhóm hàng bạn không được xem')
  }

  @Get('products/:id/stock')
  @RequirePermission('catalog.product.view')
  async stock(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const p = await this.products.get(id)
    await this.assertGroup(a, p.categoryId)
    const base = p.masterUnitId ?? p.id
    const rows = await StockQuery.onHand(this.pool, { productIds: [base] })
    const allowed = a.isOwner
      ? null
      : new Set(
          (
            await this.pool.query(`SELECT branch_id FROM user_branch_roles WHERE user_id = $1`, [a.userId])
          ).rows.map((x) => x.branch_id),
        )
    // Vòng 6 (KV-031): liệt kê mọi kho của mọi chi nhánh được xem (kể cả tồn 0) + SL khách đặt chưa giao.
    const wh = await this.pool.query<{
      id: string
      name: string
      branch_id: string
      branch_name: string
      active: boolean
    }>(
      `SELECT w.id, w.name, w.branch_id, b.name AS branch_name, (w.status = 'ACTIVE' AND b.status = 'ACTIVE') AS active
         FROM warehouses w JOIN branches b ON b.id = w.branch_id
        ORDER BY b.name, w.is_default DESC, w.name`,
    )
    const ordered = await this.pool.query<{ branch_id: string; qty: string }>(
      `SELECT o.branch_id, trim_scale(SUM((ol.qty - ol.delivered_qty) * pr.conversion_value))::text AS qty
         FROM order_lines ol JOIN orders o ON o.id = ol.order_id JOIN products pr ON pr.id = ol.product_id
        WHERE o.status = 'OPEN' AND COALESCE(pr.master_unit_id, pr.id) = $1 AND ol.qty > ol.delivered_qty
        GROUP BY o.branch_id`,
      [base],
    )
    const orderedBy = new Map(ordered.rows.map((x) => [x.branch_id, x.qty]))
    const byWh = new Map(rows.map((r) => [r.warehouseId, r]))
    const seenBranch = new Set<string>()
    return {
      unitName: p.masterUnitId ? (await this.products.get(p.masterUnitId)).unitName : p.unitName,
      items: wh.rows
        .filter((w) => (!allowed || allowed.has(w.branch_id)) && (w.active || byWh.has(w.id)))
        .map((w) => {
          const r = byWh.get(w.id)
          // SL khách đặt tính theo chi nhánh → chỉ gắn vào dòng kho đầu tiên của chi nhánh.
          const first = !seenBranch.has(w.branch_id)
          seenBranch.add(w.branch_id)
          return {
            branchId: w.branch_id,
            branchName: w.branch_name,
            warehouseId: w.id,
            warehouseName: w.name,
            onHand: r ? r.onHand.toString() : '0',
            reserved: r ? r.reserved.toString() : '0',
            customerOrdered: (first && orderedBy.get(w.branch_id)) || '0',
          }
        }),
    }
  }

  /** Thẻ kho (đơn vị cơ bản) của chi nhánh đang làm việc. Giá vốn chỉ trả khi có quyền cost.view. */
  @Get('products/:id/stock-card')
  @RequirePermission('catalog.product.view')
  async stockCard(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Query() q: StockCardQuery,
  ) {
    const p = await this.products.get(id)
    await this.assertGroup(a, p.categoryId)
    // CR-058 (PR5): thẻ kho của kho thuộc chi nhánh khác → xét quyền ở CHÍNH chi nhánh đó (xem hàng, xem giá vốn).
    let perms: ReadonlySet<string> = a.permissions
    if (q.warehouseId) {
      const w = await this.pool.query<{ branch_id: string }>(
        `SELECT branch_id FROM warehouses WHERE id = $1`,
        [q.warehouseId],
      )
      if (!w.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy kho')
      if (w.rows[0].branch_id !== a.branchId && !a.isOwner) {
        perms = (await this.perms.branchAccess(this.pool, a.userId, w.rows[0].branch_id, false)).permissions
        if (!perms.has('catalog.product.view'))
          throw new DomainError('BRANCH_SCOPE_DENIED', 'Kho thuộc chi nhánh bạn không được xem')
      }
    }
    // CR-059 (chủ dự án 06/12): thẻ kho chỉ người được cấp quyền "Tồn kho" mới xem — xét ở chi nhánh của kho đang xem.
    if (!a.isOwner && !perms.has('inventory.stock.view'))
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền xem thẻ kho', {
        missing: ['inventory.stock.view'],
      })
    const page = await StockQuery.stockCard(this.pool, {
      productId: p.masterUnitId ?? p.id,
      warehouseId: q.warehouseId,
      branchId: q.warehouseId ? undefined : a.branchId,
      from: new Date(q.from ?? '2000-01-01T00:00:00Z'),
      to: new Date(q.to ?? '2100-01-01T00:00:00Z'),
      cursor: q.cursor,
      limit: q.limit ? Number.parseInt(q.limit, 10) : undefined,
    })
    const showCost = perms.has('cost.view')
    // CR-060: giá giao dịch của phiếu nhập / trả hàng nhập là giá nhập → cần quyền "Xem và sửa giá nhập" ở chi nhánh của kho.
    const showBuyPrice = a.isOwner || perms.has('purchasing.price.view')
    const extra = await this.stockCardExtra(p.masterUnitId ?? p.id, page.items)
    return {
      items: page.items.map((m) => ({
        id: m.id,
        txnTime: m.txnTime.toISOString(),
        docType: m.docType,
        docId: m.docId,
        docCode: m.docCode,
        warehouseId: m.warehouseId,
        qtyChange: m.qtyChange.toString(),
        onHandAfter: m.onHandAfter.toString(),
        isReversal: m.isReversal,
        partnerType: m.partnerType,
        partnerId: m.partnerId,
        partnerName: (m.partnerId && extra.partners.get(m.partnerId)) ?? null,
        txnPrice:
          !showBuyPrice && (m.docType === 'PN' || m.docType === 'THN')
            ? null
            : (extra.prices.get(m.docId) ?? null),
        ...(showCost ? { unitCost: m.unitCost.toString(), valueChange: m.valueChange.toString() } : {}),
      })),
      nextCursor: page.nextCursor,
    }
  }

  /**
   * Vòng 6 (KV-030): tên đối tác + giá giao dịch (giá / đơn vị cơ bản = Σ thành tiền dòng ÷ Σ SL cơ bản của hàng trong chứng từ)
   * cho các dòng thẻ kho. Chỉ đọc bảng chứng từ, không đọc bảng sổ.
   */
  private async stockCardExtra(
    productId: string,
    items: { docType: string; docId: string; partnerId: string | null }[],
  ) {
    const ids = (t: string[]) => [...new Set(items.filter((m) => t.includes(m.docType)).map((m) => m.docId))]
    const partnerIds = [...new Set(items.map((m) => m.partnerId).filter((x): x is string => !!x))]
    const prices = new Map<string, string>()
    const partners = new Map<string, string>()
    const price = async (docIds: string[], sql: string) => {
      if (!docIds.length) return
      const r = await this.pool.query<{ doc_id: string; price: string }>(sql, [docIds, productId])
      for (const x of r.rows) prices.set(x.doc_id, x.price)
    }
    await price(
      ids(['HD', 'HDO']),
      `SELECT invoice_id AS doc_id, ROUND(SUM(line_amount) / NULLIF(SUM(base_qty), 0))::text AS price
         FROM invoice_lines WHERE invoice_id = ANY($1) AND base_product_id = $2 GROUP BY invoice_id`,
    )
    await price(
      ids(['PN']),
      `SELECT receipt_id AS doc_id, ROUND(SUM(line_amount) / NULLIF(SUM(base_qty), 0))::text AS price
         FROM purchase_receipt_lines WHERE receipt_id = ANY($1) AND base_product_id = $2 GROUP BY receipt_id`,
    )
    await price(
      ids(['TH']),
      `SELECT sales_return_id AS doc_id, ROUND(SUM(refund_gross) / NULLIF(SUM(base_qty), 0))::text AS price
         FROM sales_return_lines WHERE sales_return_id = ANY($1) AND base_product_id = $2 GROUP BY sales_return_id`,
    )
    await price(
      ids(['THN']),
      `SELECT return_id AS doc_id, ROUND(SUM(return_value) / NULLIF(SUM(base_qty), 0))::text AS price
         FROM purchase_return_lines WHERE return_id = ANY($1) AND base_product_id = $2 GROUP BY return_id`,
    )
    if (partnerIds.length) {
      const r = await this.pool.query<{ id: string; name: string }>(
        `SELECT id, name FROM customers WHERE id = ANY($1) UNION ALL SELECT id, name FROM suppliers WHERE id = ANY($1)`,
        [partnerIds],
      )
      for (const x of r.rows) partners.set(x.id, x.name)
    }
    return { prices, partners }
  }

  /** Tìm nhanh khi quét mã / gõ tìm (màn hình bán, lập phiếu). */
  @Get('lookup')
  @RequirePermission('catalog.product.view')
  async lookup(@CurrentAuth() a: AuthContext, @Query() q: LookupQuery) {
    const show = (p: Awaited<ReturnType<typeof CatalogQuery.lookup>>) =>
      p && { ...p, conversionValue: p.conversionValue.toString(), basePrice: p.basePrice.toString() }
    const allowed = await allowedCategoryIds(this.pool, a) // CR-050: nhóm hàng được xem
    if (q.code || q.barcode) {
      const p = await CatalogQuery.lookup(this.pool, (q.code ?? q.barcode)!, a.branchId!)
      return { item: p && inGroups(allowed, p.categoryId) ? show(p) : null }
    }
    const list = await CatalogQuery.searchProducts(this.pool, q.q ?? '', a.branchId!, {
      limit: allowed ? 60 : 20,
    })
    return {
      items: list
        .filter((p) => inGroups(allowed, p.categoryId))
        .slice(0, 20)
        .map((p) => show(p)),
    }
  }
}
