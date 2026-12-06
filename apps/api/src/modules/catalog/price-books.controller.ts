import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseArrayPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator'
import { DomainError } from '@kiot/contracts'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import {
  type AuthContext,
  CurrentAuth,
  IsDecimalString,
  IsUuidStr,
  RequirePermission,
  validationExceptionFactory,
} from '../platform'
import { PriceBookUpdater } from './price-updater'
import { PriceBooksService } from './price-books.service'

const BOOK_ID = /^(GENERAL|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

class ScopeDto {
  @ApiProperty({ enum: ['BRANCH', 'CUSTOMER_GROUP', 'USER'] })
  @IsIn(['BRANCH', 'CUSTOMER_GROUP', 'USER'])
  type!: 'BRANCH' | 'CUSTOMER_GROUP' | 'USER'
  @ApiProperty() @IsUuidStr() id!: string
}
class PriceBookDtoIn {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsISO8601() startAt?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsISO8601() endAt?: string | null
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
  @ApiPropertyOptional({ enum: ['GENERAL', 'PRICEBOOK', 'COST', 'LAST_PURCHASE'], nullable: true })
  @IsOptional()
  @IsIn(['GENERAL', 'PRICEBOOK', 'COST', 'LAST_PURCHASE'])
  baseSource?: 'GENERAL' | 'PRICEBOOK' | 'COST' | 'LAST_PURCHASE' | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() basePriceBookId?:
    string | null
  @ApiPropertyOptional({ enum: ['PERCENT', 'AMOUNT'], nullable: true })
  @IsOptional()
  @IsIn(['PERCENT', 'AMOUNT'])
  formulaType?: 'PERCENT' | 'AMOUNT' | null
  @ApiPropertyOptional({ type: String, nullable: true, example: '-10' })
  @IsOptional()
  @IsDecimalString({ allowNegative: true })
  formulaValue?: string | null
  @ApiPropertyOptional({ enum: ['NONE', 'UNIT', 'TEN', 'HUNDRED', 'THOUSAND', 'TEN_THOUSAND'] })
  @IsOptional()
  @IsIn(['NONE', 'UNIT', 'TEN', 'HUNDRED', 'THOUSAND', 'TEN_THOUSAND'])
  rounding?: 'NONE' | 'UNIT' | 'TEN' | 'HUNDRED' | 'THOUSAND' | 'TEN_THOUSAND'
  @ApiPropertyOptional() @IsOptional() @IsBoolean() autoUpdate?: boolean
  @ApiPropertyOptional() @IsOptional() @IsBoolean() autoAddProducts?: boolean
  @ApiPropertyOptional({ enum: ['ALLOW_WARN', 'DENY'] })
  @IsOptional()
  @IsIn(['ALLOW_WARN', 'DENY'])
  outsideRule?: 'ALLOW_WARN' | 'DENY'
  @ApiPropertyOptional({ type: [ScopeDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ScopeDto)
  scopes?: ScopeDto[]
}
export class PriceItemIn {
  @ApiProperty() @IsUuidStr() productId!: string
  @ApiProperty({ type: String, nullable: true, description: 'null = bỏ hàng khỏi bảng' })
  @ValidateIf((o) => o.price !== null)
  @IsDecimalString()
  price!: string | null
}
class AddItemsDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  productIds?: string[]
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() categoryId?: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() all?: boolean
}
class ApplyDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() addMissing?: boolean
  @ApiPropertyOptional({ description: 'Nguồn giá vốn: chi nhánh lấy giá vốn' })
  @IsOptional()
  @IsUuidStr()
  costBranchId?: string
}
class BookQuery {
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
}
class ItemsQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() categoryId?: string
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) belowCost?: string
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) onlyInBook?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class CompareQuery {
  @ApiProperty({ description: 'id cách nhau dấu phẩy (≤ 5), có thể gồm GENERAL' }) @IsString() ids!: string
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class DevicePrefDto {
  @ApiProperty() @IsUuidStr() deviceId!: string
  @ApiProperty({ type: String, nullable: true, description: "id bảng giá hoặc 'GENERAL'" })
  @ValidateIf((o) => o.lastPriceBookId !== null)
  @Matches(BOOK_ID)
  lastPriceBookId!: string | null
}

const bookIdPipe = {
  transform(v: string) {
    if (!BOOK_ID.test(v)) throw new DomainError('VALIDATION_FAILED', 'id bảng giá không hợp lệ')
    return v
  },
}

@ApiTags('catalog/price-books')
@ApiBearerAuth()
@Controller('api/v1/catalog')
export class PriceBooksController {
  constructor(
    private readonly books: PriceBooksService,
    private readonly updater: PriceBookUpdater,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  @Get('price-books')
  @RequirePermission('catalog.price_book.view')
  async list(@Query() q: BookQuery) {
    return { items: await this.books.list(q), nextCursor: null }
  }

  @Get('price-books/compare')
  @RequirePermission('catalog.price_book.view')
  compare(@CurrentAuth() a: AuthContext, @Query() q: CompareQuery) {
    return this.books.compare(
      a,
      q.ids
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      q,
    )
  }

  @Get('price-books/:id')
  @RequirePermission('catalog.price_book.view')
  get(@Param('id', bookIdPipe) id: string) {
    return this.books.get(id)
  }

  @Post('price-books')
  @RequirePermission('catalog.price_book.create')
  async create(@CurrentAuth() a: AuthContext, @Body() b: PriceBookDtoIn) {
    const id = await withTx(this.pool, (tx) => this.books.create(tx, a, b))
    this.updater.kick()
    return this.books.get(id)
  }

  @Put('price-books/:id')
  @RequirePermission('catalog.price_book.update')
  async update(
    @CurrentAuth() a: AuthContext,
    @Param('id', bookIdPipe) id: string,
    @Body() b: PriceBookDtoIn,
  ) {
    await withTx(this.pool, (tx) => this.books.update(tx, a, id, b))
    this.updater.kick()
    return this.books.get(id)
  }

  @Delete('price-books/:id')
  @RequirePermission('catalog.price_book.delete')
  @HttpCode(204)
  async remove(@CurrentAuth() a: AuthContext, @Param('id', bookIdPipe) id: string) {
    await withTx(this.pool, (tx) => this.books.remove(tx, a, id))
  }

  /** Dòng giá; id = 'GENERAL' → bảng giá chung. belowCost: hàng bán dưới giá vốn (cần quyền xem giá vốn). */
  @Get('price-books/:id/items')
  @RequirePermission('catalog.price_book.view')
  items(@CurrentAuth() a: AuthContext, @Param('id', bookIdPipe) id: string, @Query() q: ItemsQuery) {
    return this.books.items(a, id, {
      ...q,
      belowCost: q.belowCost === 'true',
      onlyInBook: q.onlyInBook === 'true',
    })
  }

  @Put('price-books/:id/items')
  @RequirePermission('catalog.price_book.update')
  @ApiBody({ type: [PriceItemIn] })
  async setItems(
    @CurrentAuth() a: AuthContext,
    @Param('id', bookIdPipe) id: string,
    @Body(
      new ParseArrayPipe({
        items: PriceItemIn,
        whitelist: true,
        forbidNonWhitelisted: true,
        exceptionFactory: validationExceptionFactory as never,
      }),
    )
    items: PriceItemIn[],
  ) {
    const changed = await withTx(this.pool, (tx) => this.books.setItems(tx, a, id, items))
    this.updater.kick()
    return { changed }
  }

  @Post('price-books/:id/items/add')
  @RequirePermission('catalog.price_book.update')
  @HttpCode(200)
  async addItems(@CurrentAuth() a: AuthContext, @Param('id', bookIdPipe) id: string, @Body() b: AddItemsDto) {
    const added = await withTx(this.pool, (tx) => this.books.addItems(tx, a, id, b))
    this.updater.kick()
    return { added }
  }

  /** Áp công thức cho toàn bảng (sau khi xác nhận). */
  @Post('price-books/:id/apply-formula')
  @RequirePermission('catalog.price_book.update')
  @HttpCode(200)
  async apply(@CurrentAuth() a: AuthContext, @Param('id', bookIdPipe) id: string, @Body() b: ApplyDto) {
    const changed = await withTx(this.pool, (tx) => this.books.applyFormula(tx, a, id, b))
    this.updater.kick()
    return { changed }
  }

  /** Lưu "bảng giá vừa dùng" theo người + máy (QĐ-07). */
  @Put('user-device-prefs')
  @HttpCode(204)
  async devicePref(@CurrentAuth() a: AuthContext, @Body() b: DevicePrefDto) {
    await this.books.setUserDevicePref(a, b.deviceId, b.lastPriceBookId)
  }
}
