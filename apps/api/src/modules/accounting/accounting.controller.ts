/**
 * API Thuế & Kế toán (CR-037): thông tin người nộp thuế, ngành nghề theo nhóm hàng, sổ sách hộ kinh doanh, tờ khai thuế,
 * hóa đơn điện tử. Sổ / tờ khai theo 1 chi nhánh (`branchId` trống = chi nhánh đang làm việc), kiểm quyền ở chi nhánh đó.
 */
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'
import { DomainError } from '@kiot/contracts'
import { HKD_GROUP_CODES } from '@kiot/domain-core'
import {
  type AuthContext,
  BranchScope,
  CurrentAuth,
  IsUuidStr,
  RequirePermission,
  UuidPipe,
  requireBranch,
  Trim,
} from '../platform'
import { EInvoiceService } from './einvoice.service'
import { BOOKS, type BookCode, TaxService } from './tax.service'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const FORMS = ['HKD_QUARTER', 'HKD_YEAR'] as const

class AccBranchQ {
  @ApiPropertyOptional({ description: 'trống = chi nhánh đang làm việc' })
  @IsOptional()
  @IsUuidStr()
  branchId?: string
}
class AccBookQ extends AccBranchQ {
  @ApiProperty({ example: '2026-01-01' }) @Matches(DAY) from!: string
  @ApiProperty({ example: '2026-03-31' }) @Matches(DAY) to!: string
}
class TaxDeclListQ extends AccBranchQ {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(2020) @Max(2100) year?: number
}
class TaxDeclPreviewQ extends AccBranchQ {
  @ApiProperty({ enum: FORMS }) @IsIn(FORMS) form!: (typeof FORMS)[number]
  @ApiProperty() @Type(() => Number) @IsInt() @Min(2020) @Max(2100) year!: number
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(4) quarter?: number
}
class TaxDeclIn {
  @ApiProperty({ enum: FORMS }) @IsIn(FORMS) form!: (typeof FORMS)[number]
  @ApiProperty() @IsInt() @Min(2020) @Max(2100) year!: number
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(4) quarter?: number
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class TaxProfileIn {
  @ApiPropertyOptional({ enum: ['HOUSEHOLD', 'ENTERPRISE'] })
  @IsOptional()
  @IsIn(['HOUSEHOLD', 'ENTERPRISE'])
  taxpayerType?: 'HOUSEHOLD' | 'ENTERPRISE'
  @ApiPropertyOptional({ enum: ['RATE', 'PROFIT'] }) @IsOptional() @IsIn(['RATE', 'PROFIT']) hkdMethod?:
    'RATE' | 'PROFIT'
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  taxpayerName?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(20) taxCode?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(300) address?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(30) phone?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(200) email?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  bankAccount?: string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  taxOffice?: string | null
  @ApiPropertyOptional({ enum: HKD_GROUP_CODES }) @IsOptional() @IsIn(HKD_GROUP_CODES) defaultGroup?:
    'GOODS' | 'SERVICE' | 'RENTAL' | 'PRODUCTION' | 'OTHER'
}
class TaxCategoryGroupItem {
  @ApiProperty() @IsUuidStr() categoryId!: string
  @ApiProperty({ type: String, nullable: true, enum: HKD_GROUP_CODES })
  @IsOptional()
  @IsIn(HKD_GROUP_CODES)
  groupCode!: string | null
}
class TaxCategoryGroupsIn {
  @ApiProperty({ type: [TaxCategoryGroupItem] })
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => TaxCategoryGroupItem)
  items!: TaxCategoryGroupItem[]
}

// ───────── hóa đơn điện tử ─────────
class EInvoiceAccountIn {
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiProperty({ example: 'SANDBOX' }) @IsString() @IsNotEmpty() @MaxLength(30) provider!: string
  @ApiProperty({ example: '0101234567' }) @IsString() @IsNotEmpty() @MaxLength(20) taxCode!: string
  @ApiPropertyOptional({ type: String, nullable: true, example: '1' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  templateCode?: string | null
  @ApiProperty({ example: '1C26TAA' }) @IsString() @IsNotEmpty() @MaxLength(20) series!: string
  @ApiPropertyOptional({ type: [String], nullable: true })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  branchIds?: string[] | null
  @ApiPropertyOptional() @IsOptional() @IsBoolean() autoIssue?: boolean
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
  @ApiPropertyOptional({
    type: Object,
    description: 'Thông tin đăng nhập nhà cung cấp — ô trống = giữ giá trị cũ',
  })
  @IsOptional()
  @IsObject()
  config?: Record<string, string>
}
class EInvoiceBuyerIn {
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(200) name?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  organization?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(20) taxCode?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(300) address?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsEmail() @MaxLength(200) email?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(30) phone?:
    string | null
}
class EInvoiceIssueIn {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUuidStr({ each: true })
  invoiceIds!: string[]
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() accountId?: string
  @ApiPropertyOptional({ type: EInvoiceBuyerIn, description: 'Sửa người mua (chỉ khi phát hành 1 hóa đơn)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => EInvoiceBuyerIn)
  buyer?: EInvoiceBuyerIn
}
class EInvoiceRetryIn {
  @ApiPropertyOptional({ type: EInvoiceBuyerIn })
  @IsOptional()
  @ValidateNested()
  @Type(() => EInvoiceBuyerIn)
  buyer?: EInvoiceBuyerIn
}
const E_STATUSES = ['NOT_ISSUED', 'PROCESSING', 'ISSUED', 'ERROR'] as const
class EInvoiceListQuery {
  @ApiProperty({ example: '2026-12-01' }) @Matches(DAY) from!: string
  @ApiProperty({ example: '2026-12-31' }) @Matches(DAY) to!: string
  @ApiPropertyOptional({ enum: E_STATUSES }) @IsOptional() @IsIn(E_STATUSES) status?: string
  @ApiPropertyOptional({ description: 'mã hóa đơn / tên, SĐT khách' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\|[0-9a-f-]{36}$/i)
  cursor?: string
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number
}

@ApiTags('accounting')
@ApiBearerAuth()
@Controller('api/v1/accounting')
export class AccountingController {
  constructor(
    private readonly tax: TaxService,
    private readonly einv: EInvoiceService,
  ) {}

  // ───────── thông tin người nộp thuế ─────────
  @Get('tax-profile')
  @BranchScope()
  async profile(@CurrentAuth() a: AuthContext, @Query() q: AccBranchQ) {
    const sc = await this.tax.scope(a, 'accounting.tax.view', q.branchId)
    return this.tax.profile(sc.branchId)
  }

  @Put('tax-profile')
  @BranchScope()
  async saveProfile(@CurrentAuth() a: AuthContext, @Query() q: AccBranchQ, @Body() b: TaxProfileIn) {
    const sc = await this.tax.scope(a, 'accounting.tax.manage', q.branchId)
    return this.tax.saveProfile(a, sc.branchId, b)
  }

  /** Ngành nghề + tỷ lệ % thuế; ngành của từng nhóm hàng (gán / thực dùng). */
  @Get('tax-groups')
  @BranchScope()
  async groups(@CurrentAuth() a: AuthContext, @Query() q: AccBranchQ) {
    const sc = await this.tax.scope(a, 'accounting.tax.view', q.branchId)
    return this.tax.categoryGroups(sc.branchId)
  }

  /** Gán ngành nghề cho nhóm hàng (dùng chung toàn chuỗi). groupCode null = bỏ gán (theo nhóm cha / mặc định). */
  @Put('tax-groups')
  @RequirePermission('accounting.tax.manage')
  @HttpCode(204)
  async saveGroups(@CurrentAuth() a: AuthContext, @Body() b: TaxCategoryGroupsIn) {
    await this.tax.saveCategoryGroups(a, b.items)
  }

  // ───────── sổ sách ─────────
  @Get('books/:book')
  @BranchScope()
  async book(@CurrentAuth() a: AuthContext, @Param('book') book: string, @Query() q: AccBookQ) {
    if (!(BOOKS as readonly string[]).includes(book)) throw new DomainError('NOT_FOUND', 'Không có sổ này')
    const sc = await this.tax.scope(a, 'accounting.tax.view', q.branchId)
    return this.tax.book(sc, book as BookCode, q.from, q.to)
  }

  // ───────── tờ khai ─────────
  @Get('tax-declarations')
  @BranchScope()
  async declarations(@CurrentAuth() a: AuthContext, @Query() q: TaxDeclListQ) {
    const sc = await this.tax.scope(a, 'accounting.tax.view', q.branchId)
    return { items: await this.tax.listDeclarations(sc.branchId, q.year) }
  }

  @Get('tax-declarations/preview')
  @BranchScope()
  async preview(@CurrentAuth() a: AuthContext, @Query() q: TaxDeclPreviewQ) {
    const sc = await this.tax.scope(a, 'accounting.tax.view', q.branchId)
    return this.tax.declarationPreview(sc, q.form, q.year, q.quarter)
  }

  @Post('tax-declarations')
  @BranchScope()
  async createDecl(@CurrentAuth() a: AuthContext, @Query() q: AccBranchQ, @Body() b: TaxDeclIn) {
    const sc = await this.tax.scope(a, 'accounting.tax.manage', q.branchId)
    return this.tax.createDeclaration(a, sc, b)
  }

  @Get('tax-declarations/:id')
  @BranchScope()
  async getDecl(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const d = await this.tax.getDeclaration(id)
    await this.tax.scope(a, 'accounting.tax.view', d.branchId)
    return d
  }

  @Post('tax-declarations/:id/submit')
  @BranchScope()
  @HttpCode(200)
  async submitDecl(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.tax.scope(a, 'accounting.tax.manage', (await this.tax.getDeclaration(id)).branchId)
    return this.tax.submitDeclaration(a, id)
  }

  @Delete('tax-declarations/:id')
  @BranchScope()
  @HttpCode(204)
  async deleteDecl(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.tax.scope(a, 'accounting.tax.manage', (await this.tax.getDeclaration(id)).branchId)
    await this.tax.deleteDeclaration(a, id)
  }

  // ───────── hóa đơn điện tử ─────────
  @Get('einvoice/providers')
  @RequirePermission('accounting.einvoice.view')
  providers() {
    return { items: this.einv.providers() }
  }

  @Get('einvoice/accounts')
  @RequirePermission('accounting.einvoice.view')
  async accounts() {
    return { items: await this.einv.accounts() }
  }

  @Post('einvoice/accounts')
  @RequirePermission('accounting.einvoice.config')
  createAccount(@CurrentAuth() a: AuthContext, @Body() b: EInvoiceAccountIn) {
    return this.einv.createAccount(a, b)
  }

  @Put('einvoice/accounts/:id')
  @RequirePermission('accounting.einvoice.config')
  updateAccount(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: EInvoiceAccountIn,
  ) {
    return this.einv.updateAccount(a, id, b)
  }

  /** Hóa đơn bán của chi nhánh đang làm việc kèm trạng thái HĐĐT. */
  @Get('einvoice/invoices')
  @RequirePermission('accounting.einvoice.view')
  invoices(@CurrentAuth() a: AuthContext, @Query() q: EInvoiceListQuery) {
    return this.einv.invoices({ ...q, branchId: requireBranch(a) })
  }

  @Get('einvoice/documents/:id')
  @RequirePermission('accounting.einvoice.view')
  document(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.einv.document(id, requireBranch(a))
  }

  /** Phát hành HĐĐT cho 1 hoặc nhiều hóa đơn (gửi ngay; lỗi mạng tự gửi lại). */
  @Post('einvoice/issue')
  @RequirePermission('accounting.einvoice.issue')
  @HttpCode(200)
  async issue(@CurrentAuth() a: AuthContext, @Body() b: EInvoiceIssueIn) {
    return { items: await this.einv.issue(a, requireBranch(a), b) }
  }

  @Post('einvoice/documents/:id/retry')
  @RequirePermission('accounting.einvoice.issue')
  @HttpCode(200)
  retry(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: EInvoiceRetryIn) {
    return this.einv.retry(a, requireBranch(a), id, b.buyer)
  }

  /** Bỏ HĐĐT thử nghiệm → hóa đơn hủy / sửa được lại. */
  @Post('einvoice/documents/:id/void-sandbox')
  @RequirePermission('accounting.einvoice.issue')
  @HttpCode(204)
  async voidSandbox(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.einv.voidSandbox(a, requireBranch(a), id)
  }
}
