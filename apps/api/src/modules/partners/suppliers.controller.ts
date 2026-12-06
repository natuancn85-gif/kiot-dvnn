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
  dropDebtFilters,
  dropPhoneIfHidden,
  hideDebt,
  hideDebtPage,
  maskPage,
  maskPartner,
} from './phone-mask'
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger'
import {
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator'
import { DomainError } from '@kiot/contracts'
import { PartnerQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import {
  type AuthContext,
  CurrentAuth,
  IsDecimalString,
  IsUuidStr,
  PermissionService,
  RequirePermission,
  Trim,
  UuidPipe,
  newId,
} from '../platform'
import { SuppliersService } from './suppliers.service'

class SupplierDtoIn {
  @ApiPropertyOptional({ description: 'Để trống = tự sinh NCC000001' })
  @IsOptional()
  @Matches(/^[A-Za-z0-9._-]{1,40}$/)
  code?: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @Matches(/^[0-9+ .-]{8,20}$/) phone?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsEmail() email?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(500) address?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(200) area?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(200) ward?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  organization?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(20) taxCode?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  contactName?: string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsUuidStr() groupId?: string | null
  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  paymentTermsDays?: number | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(2000) note?:
    string | null
}
const SIGNED_MONEY = { maxScale: 2, allowNegative: true }
class SupplierQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() groupId?: string
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'ALL'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE', 'ALL'])
  status?: string
  @ApiPropertyOptional({ description: 'Xem NCC chi nhánh khác (cần quyền partners.other_branch.view)' })
  @IsOptional()
  @IsUuidStr()
  branchId?: string
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) withDebt?: string
  @ApiPropertyOptional({ description: 'H10 (KV-051): nợ cần trả từ' })
  @IsOptional()
  @IsDecimalString(SIGNED_MONEY)
  debtFrom?: string
  @ApiPropertyOptional({ description: 'Nợ cần trả tới' })
  @IsOptional()
  @IsDecimalString(SIGNED_MONEY)
  debtTo?: string
  @ApiPropertyOptional({ description: 'Tổng mua từ' })
  @IsOptional()
  @IsDecimalString(SIGNED_MONEY)
  purchasedFrom?: string
  @ApiPropertyOptional({ description: 'Tổng mua tới' })
  @IsOptional()
  @IsDecimalString(SIGNED_MONEY)
  purchasedTo?: string
  @ApiPropertyOptional({ enum: ['code', 'name', 'created'], description: 'Sắp xếp (mặc định theo mã)' })
  @IsOptional()
  @IsIn(['code', 'name', 'created'])
  sort?: 'code' | 'name' | 'created'
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class LedgerQuery {
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d+$/) cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class GroupDto {
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

@ApiTags('partners/suppliers')
@ApiBearerAuth()
@Controller('api/v1/partners')
export class SuppliersController {
  constructor(
    private readonly suppliers: SuppliersService,
    private readonly perms: PermissionService,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  /** NCC chỉ dùng ở chi nhánh của nó (QĐ-09); xem chi nhánh khác cần quyền riêng + quyền ở chi nhánh đó. */
  private async assertBranch(a: AuthContext, branchId: string) {
    if (branchId === a.branchId || a.isOwner) return
    if (!a.permissions.has('partners.other_branch.view'))
      throw new DomainError('BRANCH_SCOPE_DENIED', 'NCC thuộc chi nhánh khác', { branchId })
    const acc = await this.perms.branchAccess(this.pool, a.userId, branchId, false)
    if (!acc.member)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không làm việc ở chi nhánh này', { branchId })
  }
  private async own(a: AuthContext, id: string, write = false) {
    const s = await this.suppliers.get(id)
    if (write ? s.branchId !== a.branchId : false)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Chỉ sửa NCC của chi nhánh đang làm việc')
    await this.assertBranch(a, s.branchId)
    return s
  }

  @Get('suppliers')
  @RequirePermission('partners.supplier.view')
  async list(@CurrentAuth() a: AuthContext, @Query() q: SupplierQuery) {
    const branchId = q.branchId ?? a.branchId!
    await this.assertBranch(a, branchId)
    const f = dropDebtFilters(a, 'supplier', q)
    return hideDebtPage(
      a,
      'supplier',
      maskPage(a, 'supplier', await this.suppliers.list(branchId, { ...f, withDebt: f.withDebt === 'true' })),
    )
  }

  @Get('suppliers/export')
  @RequirePermission('partners.supplier.export')
  async export(@CurrentAuth() a: AuthContext) {
    return new StreamableFile(await this.suppliers.export(a, a.branchId!), {
      type: XLSX,
      disposition: 'attachment; filename="nha-cung-cap.xlsx"',
    })
  }

  @Post('suppliers/import')
  @RequirePermission('partners.supplier.import')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  importFile(@CurrentAuth() a: AuthContext, @UploadedFile() file: { buffer: Buffer } | undefined) {
    if (!file) throw new DomainError('VALIDATION_FAILED', 'Chưa chọn file')
    return this.suppliers.import(a, a.branchId!, file.buffer)
  }

  @Get('suppliers/:id')
  @RequirePermission('partners.supplier.view')
  async get(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return hideDebt(a, 'supplier', maskPartner(a, 'supplier', await this.own(a, id)))
  }

  @Post('suppliers')
  @RequirePermission('partners.supplier.create')
  async create(@CurrentAuth() a: AuthContext, @Body() b: SupplierDtoIn) {
    const id = await withTx(this.pool, (tx) => this.suppliers.create(tx, a, a.branchId!, b))
    return maskPartner(a, 'supplier', await this.suppliers.get(id))
  }

  @Put('suppliers/:id')
  @RequirePermission('partners.supplier.update')
  async update(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: SupplierDtoIn) {
    await this.own(a, id, true)
    await withTx(this.pool, (tx) => this.suppliers.update(tx, a, id, dropPhoneIfHidden(a, 'supplier', b)))
    return maskPartner(a, 'supplier', await this.suppliers.get(id))
  }

  @Post('suppliers/:id/deactivate')
  @RequirePermission('partners.supplier.update')
  @HttpCode(200)
  async deactivate(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.own(a, id, true)
    await withTx(this.pool, (tx) => this.suppliers.setStatus(tx, a, id, 'INACTIVE'))
    return this.suppliers.get(id)
  }

  @Post('suppliers/:id/activate')
  @RequirePermission('partners.supplier.update')
  @HttpCode(200)
  async activate(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.own(a, id, true)
    await withTx(this.pool, (tx) => this.suppliers.setStatus(tx, a, id, 'ACTIVE'))
    return this.suppliers.get(id)
  }

  @Delete('suppliers/:id')
  @RequirePermission('partners.supplier.delete')
  @HttpCode(204)
  async remove(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.own(a, id, true)
    await withTx(this.pool, (tx) => this.suppliers.remove(tx, a, id))
  }

  /** Công nợ: số dư + chứng từ còn nợ (tuổi nợ theo chứng từ). */
  @Get('suppliers/:id/debt')
  @RequirePermission('partners.supplier.debt.view')
  async debt(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const s = await this.own(a, id)
    const open = await PartnerQuery.openDocuments(this.pool, { type: 'SUPPLIER', partnerId: id })
    const today = Date.now()
    return {
      debt: s.debt,
      unallocatedCredit: s.unallocatedCredit,
      openDocuments: open.map((d) => ({
        docType: d.docType,
        docId: d.docId,
        code: d.code,
        txnTime: d.txnTime.toISOString(),
        side: d.side,
        original: d.original.toString(),
        remaining: d.remaining.toString(),
        ageDays: Math.trunc((today - d.txnTime.getTime()) / 86_400_000),
      })),
    }
  }

  /** Lịch sử công nợ (sổ công nợ: nhập hàng, thanh toán, điều chỉnh, hủy…), mới nhất trước. */
  @Get('suppliers/:id/history')
  @RequirePermission('partners.supplier.debt.view')
  async history(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Query() q: LedgerQuery) {
    await this.own(a, id)
    const page = await PartnerQuery.ledger(this.pool, {
      type: 'SUPPLIER',
      partnerId: id,
      cursor: q.cursor,
      limit: q.limit ? Number.parseInt(q.limit, 10) : undefined,
    })
    return {
      items: page.items.map((x) => ({
        id: x.id,
        txnTime: x.txnTime.toISOString(),
        docType: x.docType,
        docId: x.docId,
        docCode: x.docCode,
        amountChange: x.amountChange.toString(),
        balanceAfter: x.balanceAfter.toString(),
        isReversal: x.isReversal,
      })),
      nextCursor: page.nextCursor,
    }
  }

  // ───────────── Nhóm NCC ─────────────
  @Get('supplier-groups')
  @RequirePermission('partners.supplier.view')
  async groups() {
    const r = await this.pool.query(`SELECT id, name FROM supplier_groups ORDER BY lower(name)`)
    return { items: r.rows, nextCursor: null }
  }

  @Post('supplier-groups')
  @RequirePermission('partners.supplier.update')
  async createGroup(@CurrentAuth() a: AuthContext, @Body() b: GroupDto) {
    const id = newId()
    await this.pool.query(
      `INSERT INTO supplier_groups(id, name, created_by, updated_by) VALUES ($1,$2,$3,$3)`,
      [id, b.name.trim(), a.userId],
    )
    return { id, name: b.name.trim() }
  }

  @Put('supplier-groups/:id')
  @RequirePermission('partners.supplier.update')
  async renameGroup(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: GroupDto) {
    const r = await this.pool.query(
      `UPDATE supplier_groups SET name = $2, updated_by = $3, updated_at = now() WHERE id = $1`,
      [id, b.name.trim(), a.userId],
    )
    if (!r.rowCount) throw new DomainError('NOT_FOUND', 'Không tìm thấy nhóm')
    return { id, name: b.name.trim() }
  }

  /** Xóa nhóm không xóa NCC (NCC thành "không nhóm"). */
  @Delete('supplier-groups/:id')
  @RequirePermission('partners.supplier.update')
  @HttpCode(204)
  @ApiQuery({
    name: 'confirm',
    required: false,
    description:
      'Nhóm còn NCC: phải gửi confirm=true (màn hình đã hỏi lại người dùng) — NCC thành "không nhóm"',
  })
  async deleteGroup(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Query('confirm') confirm?: string,
  ) {
    await withTx(this.pool, (tx) => this.suppliers.removeGroup(tx, a, id, confirm === 'true'))
  }
}
