/**
 * Mẫu in (01 A5): HTML + biến {Ten_Bien}, điền ở trình duyệt (@kiot/contracts renderTemplate). S05: lưu/sửa/đặt lại;
 * S16: mẫu chuẩn từng loại + khổ (BUILTIN_TEMPLATES), mẫu đang dùng theo chi nhánh (`/resolve`).
 * Tối đa 5 mẫu mỗi loại chứng từ (theo chi nhánh hoặc dùng chung).
 */
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator'
import {
  DomainError,
  PAPER_SIZES,
  PRINT_DOC_TYPES,
  builtinTemplate as builtinOf,
  sanitizeTemplateHtml,
} from '@kiot/contracts'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../../db.provider'
import { AuditService } from '../audit/audit.service'
import type { AuthContext } from '../auth/context'
import { CurrentAuth, RequirePermission } from '../auth/decorators'
import { newId } from '../common/ids'
import { IsUuidStr, UuidPipe, Trim } from '../common/validation'
import { PermissionService } from '../permissions/permission.service'

const PAPER = PAPER_SIZES
export const MAX_TEMPLATES_PER_TYPE = 5

/** Mẫu gốc (S16): mẫu chuẩn theo loại + khổ giấy. */
export function builtinTemplate(docType: string, paperSize?: string): string {
  return builtinOf(docType, paperSize).html
}

class TemplateDto {
  @ApiProperty({ enum: PRINT_DOC_TYPES }) @IsIn(PRINT_DOC_TYPES) docType!: string
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
  @ApiProperty({ enum: PAPER }) @IsIn(PAPER) paperSize!: (typeof PAPER)[number]
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200_000) html?: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean
  @ApiPropertyOptional({ description: 'Để trống = dùng chung mọi chi nhánh' })
  @IsOptional()
  @IsUuidStr()
  branchId?: string
}
class UpdateTemplateDto {
  @ApiPropertyOptional() @IsOptional() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name?: string
  @ApiPropertyOptional({ enum: PAPER }) @IsOptional() @IsIn(PAPER) paperSize?: (typeof PAPER)[number]
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200_000) html?: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean
}
class TemplateQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() docType?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() branchId?: string
}
class ResolveQuery {
  @ApiProperty({ enum: PRINT_DOC_TYPES }) @IsIn(PRINT_DOC_TYPES) docType!: string
  @ApiPropertyOptional({ description: 'Mẫu chọn cụ thể; trống = mẫu mặc định của chi nhánh' })
  @IsOptional()
  @IsUuidStr()
  templateId?: string
  @ApiPropertyOptional({ enum: PAPER, description: 'Khổ muốn in khi chưa có mẫu riêng (vd. máy in K57)' })
  @IsOptional()
  @IsIn(PAPER)
  paperSize?: string
}

const toDto = (x: Record<string, unknown>) => ({
  id: x.id as string,
  docType: x.doc_type as string,
  name: x.name as string,
  paperSize: x.paper_size as string,
  html: x.html as string,
  isDefault: x.is_default as boolean,
  branchId: (x.branch_id as string) ?? null,
})

@ApiTags('platform/print-templates')
@ApiBearerAuth()
@Controller('api/v1/platform/print-templates')
export class PrintTemplatesController {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
  ) {}

  /**
   * Rà bảo mật 04/12/2026: mẫu dùng chung (branchId null) chỉ Chủ cửa hàng tạo / sửa; mẫu chi nhánh cần quyền quản lý mẫu in
   * ở CHÍNH chi nhánh đó (không chỉ ở chi nhánh đang làm).
   */
  private async assertManage(a: AuthContext, branchId: string | null) {
    if (a.isOwner) return
    if (!branchId)
      throw new DomainError('PERMISSION_DENIED', 'Chỉ Chủ cửa hàng tạo / sửa mẫu in dùng chung mọi chi nhánh')
    const acc =
      branchId === a.branchId
        ? { member: true, permissions: a.permissions }
        : await this.perms.branchAccess(this.pool, a.userId, branchId, false)
    if (!acc.member || !acc.permissions.has('platform.print_template.update'))
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không có quyền sửa mẫu in của chi nhánh này', {
        branchId,
      })
  }

  /** Xem mẫu của chi nhánh khác chi nhánh đang làm → phải thuộc chi nhánh đó. */
  private async assertView(a: AuthContext, branchId: string | null) {
    if (a.isOwner || !branchId || branchId === a.branchId) return
    const acc = await this.perms.branchAccess(this.pool, a.userId, branchId, false)
    if (!acc.member)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không làm việc ở chi nhánh này', { branchId })
  }

  private async get(db: DbPool | DbClient, id: string) {
    const r = await db.query(`SELECT * FROM print_templates WHERE id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy mẫu in')
    return toDto(r.rows[0])
  }

  private async clearDefault(tx: DbClient, docType: string, branchId: string | null, exceptId: string) {
    await tx.query(
      `UPDATE print_templates SET is_default = false, updated_at = now()
       WHERE doc_type = $1 AND branch_id IS NOT DISTINCT FROM $2 AND is_default AND id <> $3`,
      [docType, branchId, exceptId],
    )
  }

  /** Mẫu của chi nhánh đang làm việc + mẫu dùng chung. */
  @Get()
  async list(@CurrentAuth() a: AuthContext, @Query() q: TemplateQuery) {
    const branchId = q.branchId ?? a.branchId ?? null
    await this.assertView(a, branchId)
    const r = await this.pool.query(
      `SELECT * FROM print_templates WHERE ($1::text IS NULL OR doc_type = $1)
         AND (branch_id IS NULL OR branch_id = $2) ORDER BY doc_type, branch_id NULLS FIRST, name`,
      [q.docType ?? null, branchId],
    )
    return { items: r.rows.map(toDto), nextCursor: null }
  }

  /**
   * Mẫu dùng để in: mẫu chọn → mẫu mặc định của chi nhánh → mẫu mặc định dùng chung → mẫu gốc (theo khổ).
   * id = null khi là mẫu gốc.
   */
  @Get('resolve')
  async resolve(@CurrentAuth() a: AuthContext, @Query() q: ResolveQuery) {
    if (q.templateId) {
      const t = await this.get(this.pool, q.templateId)
      await this.assertView(a, t.branchId)
      if (t.docType !== q.docType)
        throw new DomainError('VALIDATION_FAILED', 'Mẫu không thuộc loại chứng từ này')
      return t
    }
    const r = await this.pool.query(
      `SELECT * FROM print_templates WHERE doc_type = $1 AND is_default AND (branch_id IS NULL OR branch_id = $2)
         AND ($3::text IS NULL OR paper_size = $3)
       ORDER BY branch_id NULLS LAST LIMIT 1`,
      [q.docType, a.branchId ?? null, q.paperSize ?? null],
    )
    if (r.rows[0]) return toDto(r.rows[0])
    const b = builtinOf(q.docType, q.paperSize)
    return {
      id: null,
      docType: q.docType,
      name: b.name,
      paperSize: b.paperSize,
      html: b.html,
      isDefault: true,
      branchId: null,
    }
  }

  @Get(':id')
  async getOne(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const t = await this.get(this.pool, id)
    await this.assertView(a, t.branchId)
    return t
  }

  @Post()
  @RequirePermission('platform.print_template.update')
  async create(@CurrentAuth() a: AuthContext, @Body() b: TemplateDto) {
    await this.assertManage(a, b.branchId ?? null)
    const id = newId()
    await withTx(this.pool, async (tx) => {
      const n = await tx.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM print_templates WHERE doc_type = $1 AND branch_id IS NOT DISTINCT FROM $2`,
        [b.docType, b.branchId ?? null],
      )
      if (n.rows[0]!.n >= MAX_TEMPLATES_PER_TYPE)
        throw new DomainError(
          'VALIDATION_FAILED',
          `Tối đa ${MAX_TEMPLATES_PER_TYPE} mẫu cho mỗi loại chứng từ`,
        )
      await tx.query(
        `INSERT INTO print_templates(id, doc_type, name, paper_size, html, is_default, branch_id, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)`,
        [
          id,
          b.docType,
          b.name,
          b.paperSize,
          b.html !== undefined ? sanitizeTemplateHtml(b.html) : builtinTemplate(b.docType, b.paperSize),
          false,
          b.branchId ?? null,
          a.userId,
        ],
      )
      if (b.isDefault) {
        await this.clearDefault(tx, b.docType, b.branchId ?? null, id)
        await tx.query(`UPDATE print_templates SET is_default = true WHERE id = $1`, [id])
      }
      await this.audit.write(tx, a, {
        module: 'platform',
        action: 'CREATE',
        entityType: 'print_template',
        entityId: id,
        entityCode: b.name,
      })
    })
    return this.get(this.pool, id)
  }

  @Put(':id')
  @RequirePermission('platform.print_template.update')
  async update(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: UpdateTemplateDto,
  ) {
    await withTx(this.pool, async (tx) => {
      const t = await this.get(tx, id)
      await this.assertManage(a, t.branchId)
      if (b.isDefault) await this.clearDefault(tx, t.docType, t.branchId, id)
      await tx.query(
        `UPDATE print_templates SET name = COALESCE($2, name), paper_size = COALESCE($3, paper_size), html = COALESCE($4, html),
           is_default = COALESCE($5, is_default), updated_by = $6, updated_at = now() WHERE id = $1`,
        [
          id,
          b.name ?? null,
          b.paperSize ?? null,
          b.html !== undefined ? sanitizeTemplateHtml(b.html) : null,
          b.isDefault ?? null,
          a.userId,
        ],
      )
      await this.audit.write(tx, a, {
        module: 'platform',
        action: 'UPDATE',
        entityType: 'print_template',
        entityId: id,
        entityCode: t.name,
        before: { name: t.name, paperSize: t.paperSize, isDefault: t.isDefault, htmlLength: t.html.length },
        after: { name: b.name, paperSize: b.paperSize, isDefault: b.isDefault, htmlLength: b.html?.length },
      })
    })
    return this.get(this.pool, id)
  }

  /** Đặt lại về mẫu gốc. */
  @Post(':id/reset')
  @RequirePermission('platform.print_template.update')
  @HttpCode(200)
  async reset(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await withTx(this.pool, async (tx) => {
      const t = await this.get(tx, id)
      await this.assertManage(a, t.branchId)
      await tx.query(
        `UPDATE print_templates SET html = $2, updated_by = $3, updated_at = now() WHERE id = $1`,
        [id, builtinTemplate(t.docType, t.paperSize), a.userId],
      )
      await this.audit.write(tx, a, {
        module: 'platform',
        action: 'UPDATE',
        entityType: 'print_template',
        entityId: id,
        entityCode: t.name,
        after: { reset: true },
      })
    })
    return this.get(this.pool, id)
  }
}
