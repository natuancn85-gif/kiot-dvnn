/**
 * Mẫu in (01 A5): HTML + biến {Ten_Bien}, render ở trình duyệt. S05: lưu/sửa/đặt lại; mẫu chuẩn từng loại ở S16.
 * Tối đa 5 mẫu mỗi loại chứng từ (theo chi nhánh hoặc dùng chung).
 */
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator'
import { DomainError } from '@kiot/contracts'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../../db.provider'
import { AuditService } from '../audit/audit.service'
import type { AuthContext } from '../auth/context'
import { CurrentAuth, RequirePermission } from '../auth/decorators'
import { newId } from '../common/ids'
import { IsUuidStr, UuidPipe } from '../common/validation'

const PAPER = ['K57', 'K80', 'A5', 'A4', 'LABEL'] as const
export const MAX_TEMPLATES_PER_TYPE = 5

/** Mẫu gốc tạm (S16 thay bằng mẫu chuẩn từng loại). */
export function builtinTemplate(docType: string): string {
  return `<div class="phieu">
  <h3>{Ten_Cua_Hang}</h3>
  <div>{Ten_Chi_Nhanh} — {Dia_Chi_Chi_Nhanh}</div>
  <h2>${docType === 'HD' ? 'HÓA ĐƠN BÁN HÀNG' : 'PHIẾU {Ten_Loai_Chung_Tu}'}</h2>
  <div>Mã: {Ma_Chung_Tu} · {Ngay_Thang_Nam}</div>
  <table>{Bang_Hang_Hoa}</table>
  <div>Tổng cộng: {Tong_Tien_Hang}</div>
</div>`
}

class TemplateDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(20) docType!: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
  @ApiProperty({ enum: PAPER }) @IsIn(PAPER) paperSize!: (typeof PAPER)[number]
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200_000) html?: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean
  @ApiPropertyOptional({ description: 'Để trống = dùng chung mọi chi nhánh' })
  @IsOptional()
  @IsUuidStr()
  branchId?: string
}
class UpdateTemplateDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(100) name?: string
  @ApiPropertyOptional({ enum: PAPER }) @IsOptional() @IsIn(PAPER) paperSize?: (typeof PAPER)[number]
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200_000) html?: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean
}
class TemplateQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() docType?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() branchId?: string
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
  ) {}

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
    const r = await this.pool.query(
      `SELECT * FROM print_templates WHERE ($1::text IS NULL OR doc_type = $1)
         AND (branch_id IS NULL OR branch_id = $2) ORDER BY doc_type, branch_id NULLS FIRST, name`,
      [q.docType ?? null, branchId],
    )
    return { items: r.rows.map(toDto), nextCursor: null }
  }

  @Get(':id')
  getOne(@Param('id', UuidPipe) id: string) {
    return this.get(this.pool, id)
  }

  @Post()
  @RequirePermission('platform.print_template.manage')
  async create(@CurrentAuth() a: AuthContext, @Body() b: TemplateDto) {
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
          b.html ?? builtinTemplate(b.docType),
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
  @RequirePermission('platform.print_template.manage')
  async update(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: UpdateTemplateDto,
  ) {
    await withTx(this.pool, async (tx) => {
      const t = await this.get(tx, id)
      if (b.isDefault) await this.clearDefault(tx, t.docType, t.branchId, id)
      await tx.query(
        `UPDATE print_templates SET name = COALESCE($2, name), paper_size = COALESCE($3, paper_size), html = COALESCE($4, html),
           is_default = COALESCE($5, is_default), updated_by = $6, updated_at = now() WHERE id = $1`,
        [id, b.name ?? null, b.paperSize ?? null, b.html ?? null, b.isDefault ?? null, a.userId],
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
  @RequirePermission('platform.print_template.manage')
  @HttpCode(200)
  async reset(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await withTx(this.pool, async (tx) => {
      const t = await this.get(tx, id)
      await tx.query(
        `UPDATE print_templates SET html = $2, updated_by = $3, updated_at = now() WHERE id = $1`,
        [id, builtinTemplate(t.docType), a.userId],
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
