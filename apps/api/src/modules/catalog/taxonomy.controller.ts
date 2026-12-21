/** Nhóm hàng (cây 3 cấp, chỉ xóa nhóm rỗng), thương hiệu, vị trí (02 B1). Xóa = ẩn (deleted_at) — bảng đồng bộ máy bán. */
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min, ValidateIf } from 'class-validator'
import { DomainError } from '@kiot/contracts'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import {
  AuditService,
  type AuthContext,
  CurrentAuth,
  IsUuidStr,
  PermissionService,
  RequirePermission,
  Trim,
  UuidPipe,
  newId,
} from '../platform'

class CategoryDto {
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(125) name!: string
  @ApiPropertyOptional({ type: String, nullable: true })
  @ValidateIf((o) => o.parentId !== null && o.parentId !== undefined)
  @IsUuidStr()
  parentId?: string | null
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) sortOrder?: number
}
class NameDto {
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
}

export interface CategoryNode {
  id: string
  name: string
  parentId: string | null
  level: number
  sortOrder: number
  productCount: number
  children: CategoryNode[]
}

@ApiTags('catalog/taxonomy')
@ApiBearerAuth()
@Controller('api/v1/catalog')
export class TaxonomyController {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
  ) {}

  // ───────────── Nhóm hàng ─────────────
  @Get('categories')
  @RequirePermission('catalog.product.view')
  async categories(): Promise<CategoryNode[]> {
    const r = await this.pool.query(
      `SELECT c.id, c.name, c.parent_id, c.level, c.sort_order,
         (SELECT count(*)::int FROM products p WHERE p.category_id = c.id AND p.deleted_at IS NULL AND p.master_unit_id IS NULL) AS n
       FROM categories c WHERE c.deleted_at IS NULL ORDER BY c.level, c.sort_order, lower(c.name)`,
    )
    const map = new Map<string, CategoryNode>()
    const roots: CategoryNode[] = []
    for (const x of r.rows) {
      const node: CategoryNode = {
        id: x.id,
        name: x.name,
        parentId: x.parent_id,
        level: x.level,
        sortOrder: x.sort_order,
        productCount: x.n,
        children: [],
      }
      map.set(x.id, node)
      const parent = x.parent_id ? map.get(x.parent_id) : undefined
      if (parent) parent.children.push(node)
      else roots.push(node)
    }
    return roots
  }

  private async levelFor(db: DbPool | DbClient, parentId?: string | null): Promise<number> {
    if (!parentId) return 1
    const p = (
      await db.query(`SELECT level FROM categories WHERE id = $1 AND deleted_at IS NULL`, [parentId])
    ).rows[0]
    if (!p) throw new DomainError('VALIDATION_FAILED', 'Nhóm cha không tồn tại')
    if (p.level >= 3) throw new DomainError('VALIDATION_FAILED', 'Nhóm hàng tối đa 3 cấp')
    return p.level + 1
  }

  @Post('categories')
  @RequirePermission('catalog.category.create')
  async createCategory(@CurrentAuth() a: AuthContext, @Body() b: CategoryDto) {
    const id = newId()
    await withTx(this.pool, async (tx) => {
      const level = await this.levelFor(tx, b.parentId)
      await tx.query(
        `INSERT INTO categories(id, parent_id, name, level, sort_order, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$6)`,
        [id, b.parentId ?? null, b.name.trim(), level, b.sortOrder ?? 0, a.userId],
      )
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'CREATE',
        entityType: 'category',
        entityId: id,
        entityCode: b.name,
        after: b,
      })
    })
    return { id }
  }

  @Put('categories/:id')
  @RequirePermission('catalog.category.update')
  async updateCategory(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: CategoryDto,
  ) {
    await withTx(this.pool, async (tx) => {
      const cur = (
        await tx.query(`SELECT * FROM categories WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id])
      ).rows[0]
      if (!cur) throw new DomainError('NOT_FOUND', 'Không tìm thấy nhóm hàng')
      const parentId = b.parentId === undefined ? cur.parent_id : b.parentId
      if (parentId === id) throw new DomainError('VALIDATION_FAILED', 'Nhóm không làm cha của chính nó')
      const level = await this.levelFor(tx, parentId)
      // Chuyển nhóm có con: cấp mới của cháu không được quá 3; không chuyển vào con cháu của chính nó.
      const sub = await tx.query<{ id: string; depth: number }>(
        `WITH RECURSIVE t AS (SELECT id, 0 AS depth FROM categories WHERE id = $1
           UNION ALL SELECT c.id, t.depth + 1 FROM categories c JOIN t ON c.parent_id = t.id WHERE c.deleted_at IS NULL)
         SELECT id, depth FROM t`,
        [id],
      )
      if (parentId && sub.rows.some((x) => x.id === parentId))
        throw new DomainError('VALIDATION_FAILED', 'Không chuyển nhóm vào nhóm con của nó')
      const maxDepth = Math.max(...sub.rows.map((x) => x.depth))
      if (level + maxDepth > 3) throw new DomainError('VALIDATION_FAILED', 'Nhóm hàng tối đa 3 cấp')
      await tx.query(
        `UPDATE categories SET name = $2, parent_id = $3, level = $4, sort_order = COALESCE($5, sort_order), updated_by = $6, updated_at = now() WHERE id = $1`,
        [id, b.name.trim(), parentId, level, b.sortOrder ?? null, a.userId],
      )
      for (const s of sub.rows.filter((x) => x.depth > 0))
        await tx.query(`UPDATE categories SET level = $2, updated_at = now() WHERE id = $1`, [
          s.id,
          level + s.depth,
        ])
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'UPDATE',
        entityType: 'category',
        entityId: id,
        entityCode: b.name,
        before: { name: cur.name, parentId: cur.parent_id },
        after: b,
      })
    })
    return { id }
  }

  /** Chỉ xóa nhóm rỗng (không có hàng, không có nhóm con). */
  @Delete('categories/:id')
  @RequirePermission('catalog.category.delete')
  @HttpCode(204)
  async deleteCategory(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await withTx(this.pool, async (tx) => {
      const c = (
        await tx.query(`SELECT name FROM categories WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`, [id])
      ).rows[0]
      if (!c) throw new DomainError('NOT_FOUND', 'Không tìm thấy nhóm hàng')
      const used = await tx.query(
        `SELECT (SELECT count(*)::int FROM products WHERE category_id = $1 AND deleted_at IS NULL) AS p,
                (SELECT count(*)::int FROM categories WHERE parent_id = $1 AND deleted_at IS NULL) AS c`,
        [id],
      )
      const u = used.rows[0]
      if (u.p || u.c)
        throw new DomainError(
          'ENTITY_IN_USE',
          `Nhóm còn ${u.p} hàng hóa và ${u.c} nhóm con — chỉ xóa được nhóm rỗng`,
        )
      await tx.query(
        `UPDATE categories SET deleted_at = now(), updated_by = $2, updated_at = now() WHERE id = $1`,
        [id, a.userId],
      )
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'DELETE',
        entityType: 'category',
        entityId: id,
        entityCode: c.name,
      })
    })
  }

  // ───────────── Thương hiệu, vị trí ─────────────
  @Get('brands')
  @RequirePermission('catalog.product.view')
  async brands() {
    const r = await this.pool.query(
      `SELECT id, name FROM brands WHERE deleted_at IS NULL ORDER BY lower(name)`,
    )
    return { items: r.rows, nextCursor: null }
  }

  @Post('brands')
  @RequirePermission('catalog.product.update')
  async createBrand(@CurrentAuth() a: AuthContext, @Body() b: NameDto) {
    const id = newId()
    await withTx(this.pool, async (tx) => {
      await tx.query(`INSERT INTO brands(id, name, created_by, updated_by) VALUES ($1,$2,$3,$3)`, [
        id,
        b.name.trim(),
        a.userId,
      ])
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'CREATE',
        entityType: 'brand',
        entityId: id,
        entityCode: b.name,
      })
    })
    return { id, name: b.name.trim() }
  }

  @Put('brands/:id')
  @RequirePermission('catalog.product.update')
  async updateBrand(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: NameDto) {
    await withTx(this.pool, async (tx) => {
      const old = (
        await tx.query<{ name: string }>(
          `SELECT name FROM brands WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [id],
        )
      ).rows[0]
      if (!old) throw new DomainError('NOT_FOUND', 'Không tìm thấy thương hiệu')
      await tx.query(`UPDATE brands SET name = $2, updated_by = $3, updated_at = now() WHERE id = $1`, [
        id,
        b.name.trim(),
        a.userId,
      ])
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'UPDATE',
        entityType: 'brand',
        entityId: id,
        before: { name: old.name },
        after: { name: b.name.trim() },
      })
    })
    return { id, name: b.name.trim() }
  }

  @Delete('brands/:id')
  @RequirePermission('catalog.product.update')
  @HttpCode(204)
  async deleteBrand(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await withTx(this.pool, async (tx) => {
      // Khóa dòng thương hiệu TRƯỚC khi đếm (CR-056): hàng đang lưu với thương hiệu này (ProductsService.assertBrandUsable
      // giữ FOR SHARE) phải xong trước → không còn cảnh vừa xóa thương hiệu vừa có hàng mới gắn vào.
      const cur = (
        await tx.query<{ name: string }>(
          `SELECT name FROM brands WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [id],
        )
      ).rows[0]
      if (!cur) throw new DomainError('NOT_FOUND', 'Không tìm thấy thương hiệu')
      const n = (
        await tx.query(`SELECT count(*)::int AS n FROM products WHERE brand_id = $1 AND deleted_at IS NULL`, [
          id,
        ])
      ).rows[0].n
      if (n)
        throw new DomainError(
          'ENTITY_IN_USE',
          `Thương hiệu "${cur.name}" đang gắn với ${n} hàng hóa — vào Hàng hóa, lọc theo thương hiệu này, đổi sang thương hiệu khác (hoặc bỏ trống) rồi xóa lại`,
          { products: n },
        )
      const r = await tx.query<{ name: string }>(
        `UPDATE brands SET deleted_at = now(), updated_by = $2, updated_at = now() WHERE id = $1 RETURNING name`,
        [id, a.userId],
      )
      if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy thương hiệu')
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'DELETE',
        entityType: 'brand',
        entityId: id,
        before: { name: r.rows[0].name },
      })
    })
  }

  @Get('shelves')
  @RequirePermission('catalog.product.view')
  async shelves() {
    const r = await this.pool.query(`SELECT id, name FROM shelves ORDER BY lower(name)`)
    return { items: r.rows, nextCursor: null }
  }

  @Post('shelves')
  @RequirePermission('catalog.product.update')
  async createShelf(@CurrentAuth() a: AuthContext, @Body() b: NameDto) {
    const id = newId()
    await withTx(this.pool, async (tx) => {
      await tx.query(`INSERT INTO shelves(id, name, created_by, updated_by) VALUES ($1,$2,$3,$3)`, [
        id,
        b.name.trim(),
        a.userId,
      ])
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'CREATE',
        entityType: 'shelf',
        entityId: id,
        entityCode: b.name.trim(),
      })
    })
    return { id, name: b.name.trim() }
  }

  @Delete('shelves/:id')
  @RequirePermission('catalog.product.update')
  @HttpCode(204)
  async deleteShelf(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await withTx(this.pool, async (tx) => {
      // Khóa dòng vị trí trước → đếm số hàng đang gắn cho đúng, rồi mới gỡ (CR-056: có lịch sử thao tác).
      const shelf = (
        await tx.query<{ name: string }>(`SELECT name FROM shelves WHERE id = $1 FOR UPDATE`, [id])
      ).rows[0]
      if (!shelf) throw new DomainError('NOT_FOUND', 'Không tìm thấy vị trí')
      // Vị trí dùng chung cả chuỗi, còn hàng gắn vị trí theo từng chi nhánh (CR-056): chi nhánh khác đang dùng thì người xóa
      // phải có quyền sửa hàng hóa ở chi nhánh đó — không gỡ nhầm vị trí hàng của chi nhánh mình không quản lý.
      if (!a.isOwner) {
        const others = await tx.query<{ branch_id: string; name: string; n: number }>(
          `SELECT ps.branch_id, b.name, count(*)::int AS n FROM product_shelves ps JOIN branches b ON b.id = ps.branch_id
           WHERE ps.shelf_id = $1 AND ps.branch_id <> $2 GROUP BY ps.branch_id, b.name ORDER BY b.name`,
          [id, a.branchId],
        )
        for (const o of others.rows) {
          const acc = await this.perms.branchAccess(this.pool, a.userId, o.branch_id, false)
          if (!acc.member || !acc.permissions.has('catalog.product.update'))
            throw new DomainError(
              'BRANCH_SCOPE_DENIED',
              `Vị trí "${shelf.name}" đang gắn với ${o.n} hàng ở chi nhánh ${o.name} — cần quyền sửa hàng hóa ở chi nhánh đó, hoặc nhờ Chủ cửa hàng xóa`,
              { branchId: o.branch_id, products: o.n },
            )
        }
      }
      const used = await tx.query(`DELETE FROM product_shelves WHERE shelf_id = $1`, [id])
      await tx.query(`DELETE FROM shelves WHERE id = $1`, [id])
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'DELETE',
        entityType: 'shelf',
        entityId: id,
        before: { name: shelf.name, products: used.rowCount ?? 0 },
      })
    })
  }
}
