/**
 * API báo cáo (S17 — 02-api-gd1 mục 9). Chỉ đọc. `branchIds`: trống = chi nhánh đang làm việc; `all` = mọi chi nhánh
 * người dùng có quyền; hoặc danh sách id cách nhau dấu phẩy.
 */
import { Controller, Get, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator'
import { DOC_TYPES, type PermissionKey } from '@kiot/contracts'
import { type AuthContext, BranchScope, CurrentAuth, IsUuidStr } from '../platform'
import { ReportsService } from './reports.service'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const BRANCH_LIST = /^(all|[0-9a-f-]{36}(,[0-9a-f-]{36}){0,99})$/i
const GROUPS = ['day', 'branch', 'product', 'category', 'staff', 'channel', 'priceBook'] as const
/** CR-050: mỗi kiểu xem của báo cáo bán hàng = 1 ô quyền như KiotViet. */
const SALES_GROUP_PERMISSION: Record<(typeof GROUPS)[number], PermissionKey> = {
  day: 'report.sales.time',
  branch: 'report.sales.branch',
  staff: 'report.sales.staff',
  product: 'report.product.sales',
  category: 'report.product.sales',
  channel: 'report.channel.sales',
  priceBook: 'report.sales.time',
}
class DashboardQuery {
  @ApiPropertyOptional({ description: 'trống = chi nhánh đang làm việc; all = toàn chuỗi; hoặc id,id' })
  @IsOptional()
  @IsString()
  branchIds?: string
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @Matches(DAY) date?: string
  @ApiPropertyOptional({
    example: '2026-12-01',
    description: 'CR-043: khoảng ngày cho biểu đồ / danh sách (trống = tháng này)',
  })
  @IsOptional()
  @Matches(DAY)
  from?: string
  @ApiPropertyOptional({ example: '2026-12-04' }) @IsOptional() @Matches(DAY) to?: string
}
class EndOfDayQuery {
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @Matches(DAY) date?: string
  @ApiPropertyOptional({ description: 'trống = chi nhánh đang làm việc; all = toàn chuỗi; hoặc id,id' })
  @IsOptional()
  @Matches(BRANCH_LIST)
  branchId?: string
  @ApiPropertyOptional({ description: 'Lọc danh sách chứng từ / phiếu thu chi theo người lập' })
  @IsOptional()
  @IsUuidStr()
  userId?: string
  @ApiPropertyOptional({ enum: ['summary', 'sales', 'products', 'cash'] })
  @IsOptional()
  @IsIn(['summary', 'sales', 'products', 'cash'])
  view?: 'summary' | 'sales' | 'products' | 'cash'
}
class CancelledQuery {
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @Matches(DAY) from?: string
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @Matches(DAY) to?: string
  @ApiPropertyOptional({ description: 'trống = chi nhánh đang làm việc; all = toàn chuỗi; hoặc id,id' })
  @IsOptional()
  @Matches(BRANCH_LIST)
  branchId?: string
  @ApiPropertyOptional({ enum: DOC_TYPES }) @IsOptional() @IsIn(DOC_TYPES) docType?: string
  @ApiPropertyOptional({ description: 'mã chứng từ / lý do / người hủy' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class SalesQuery {
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @Matches(DAY) from?: string
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @Matches(DAY) to?: string
  @ApiPropertyOptional({ description: 'trống = chi nhánh đang làm việc; all = toàn chuỗi; hoặc id,id' })
  @IsOptional()
  @IsString()
  branchIds?: string
  @ApiPropertyOptional({
    enum: GROUPS,
    description:
      'staff = nhân viên bán, channel = kênh bán (Gói 6); category = nhóm hàng; priceBook = bảng giá của hóa đơn',
  })
  @IsOptional()
  @IsIn(GROUPS)
  groupBy?: (typeof GROUPS)[number]
  @ApiPropertyOptional({ description: 'Theo hàng / nhóm hàng: tìm mã, tên, mã vạch (không dấu, nhiều từ)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string
  @ApiPropertyOptional({ description: 'Theo hàng / nhóm hàng: lọc nhóm hàng (gồm nhóm con)' })
  @IsOptional()
  @IsUuidStr()
  categoryId?: string
}
class BusinessResultQuery {
  @ApiPropertyOptional({ example: '2026-01-01' }) @IsOptional() @Matches(DAY) from?: string
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @Matches(DAY) to?: string
  @ApiPropertyOptional({ description: 'trống = chi nhánh đang làm việc; all = toàn chuỗi; hoặc id,id' })
  @IsOptional()
  @IsString()
  branchIds?: string
  @ApiPropertyOptional({ enum: ['month', 'quarter', 'year'] })
  @IsOptional()
  @IsIn(['month', 'quarter', 'year'])
  period?: 'month' | 'quarter' | 'year'
}
class StockMovementQuery {
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @Matches(DAY) from?: string
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @Matches(DAY) to?: string
  @ApiPropertyOptional({ description: 'trống = chi nhánh đang làm việc; all = toàn chuỗi; hoặc id,id' })
  @IsOptional()
  @IsString()
  branchIds?: string
  @ApiPropertyOptional({ description: 'mã / tên hàng' }) @IsOptional() @IsString() @MaxLength(100) q?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() categoryId?: string
}
class PartnerDebtQuery {
  @ApiPropertyOptional({ enum: ['CUSTOMER', 'SUPPLIER'] })
  @IsOptional()
  @IsIn(['CUSTOMER', 'SUPPLIER'])
  partnerType?: 'CUSTOMER' | 'SUPPLIER'
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @Matches(DAY) from?: string
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @Matches(DAY) to?: string
  @ApiPropertyOptional({ description: 'trống = chi nhánh đang làm việc; all = toàn chuỗi; hoặc id,id' })
  @IsOptional()
  @IsString()
  branchIds?: string
  @ApiPropertyOptional({ description: 'mã / tên đối tác (không dấu, nhiều từ)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string
  @ApiPropertyOptional({ description: 'nhóm khách / nhóm NCC' }) @IsOptional() @IsUuidStr() groupId?: string
}
class PeriodQuery {
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @Matches(DAY) from?: string
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @Matches(DAY) to?: string
  @ApiPropertyOptional({ description: 'trống = chi nhánh đang làm việc; all = toàn chuỗi; hoặc id,id' })
  @IsOptional()
  @IsString()
  branchIds?: string
  @ApiPropertyOptional({ description: 'nhóm khách / nhóm NCC' }) @IsOptional() @IsUuidStr() groupId?: string
}

const DIMS = ['customer', 'staff', 'supplier'] as const
class PartnerProductsQuery extends PeriodQuery {
  @ApiPropertyOptional({ enum: DIMS }) @IsOptional() @IsIn(DIMS) dim?: (typeof DIMS)[number]
  @ApiPropertyOptional({ description: 'tìm mã / tên hàng' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() partnerId?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() categoryId?: string
}

@ApiTags('reports')
@ApiBearerAuth()
@Controller('api/v1/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Tổng quan: hôm nay / hôm qua / tháng, theo giờ, theo ngày, top hàng, cảnh báo. */
  @Get('dashboard')
  @BranchScope()
  async dashboard(@CurrentAuth() a: AuthContext, @Query() q: DashboardQuery) {
    return this.reports.dashboard(await this.reports.scope(a, 'report.dashboard.view', q.branchIds), q.date, {
      from: q.from,
      to: q.to,
    })
  }

  /** Báo cáo cuối ngày (đọc bảng tổng hợp ngày): view = summary | sales | products | cash. */
  @Get('end-of-day')
  @BranchScope()
  async endOfDay(@CurrentAuth() a: AuthContext, @Query() q: EndOfDayQuery) {
    const view = q.view ?? 'summary'
    const sc = await this.reports.scope(a, `report.end_of_day.${view}` as PermissionKey, q.branchId)
    const d = this.reports.checkDay(q.date, 'date')
    // CR-050: không có quyền "Xem … báo cáo cuối ngày của nhân viên khác" → chỉ số liệu của mình.
    const mine = (await this.reports.seesOtherStaff(a, sc)) ? undefined : a.userId
    switch (view) {
      case 'sales':
        return this.reports.endOfDaySales(sc, d, mine ?? q.userId)
      case 'products':
        return this.reports.endOfDayProducts(sc, d, mine)
      case 'cash':
        return this.reports.endOfDayCash(sc, d, mine ?? q.userId)
      default:
        return this.reports.endOfDaySummary(sc, d, mine)
    }
  }

  /** Chứng từ đã hủy: ngày gốc, ngày hủy (ghi âm), người hủy, lý do. */
  @Get('cancelled-docs')
  @BranchScope()
  async cancelled(@CurrentAuth() a: AuthContext, @Query() q: CancelledQuery) {
    const sc = await this.reports.scope(a, 'report.cancelled.view', q.branchId)
    return this.reports.cancelledDocs(sc, {
      ...(q.from ? { from: q.from } : {}),
      ...(q.to ? { to: q.to } : {}),
      ...(q.docType ? { docType: q.docType } : {}),
      ...(q.q?.trim() ? { q: q.q.trim() } : {}),
      ...(q.cursor ? { cursor: q.cursor } : {}),
      ...(q.limit ? { limit: Number.parseInt(q.limit, 10) } : {}),
    })
  }

  /** Bán hàng (tối thiểu lát 2): theo ngày / chi nhánh / hàng. Lợi nhuận gộp chỉ khi có cost.view. */
  @Get('sales')
  @BranchScope()
  async sales(@CurrentAuth() a: AuthContext, @Query() q: SalesQuery) {
    const sc = await this.reports.scope(a, SALES_GROUP_PERMISSION[q.groupBy ?? 'day'], q.branchIds)
    return this.reports.sales(sc, {
      ...(q.from ? { from: q.from } : {}),
      ...(q.to ? { to: q.to } : {}),
      ...(q.groupBy ? { groupBy: q.groupBy } : {}),
      ...(q.q?.trim() ? { q: q.q.trim() } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
    })
  }

  /** Gói 6: xuất nhập tồn theo kỳ (tồn đầu, nhập, xuất, tồn cuối theo hàng; giá trị khi có cost.view). */
  @Get('stock-movement')
  @BranchScope()
  async stockMovement(@CurrentAuth() a: AuthContext, @Query() q: StockMovementQuery) {
    const sc = await this.reports.scope(a, 'report.product.stock', q.branchIds)
    return this.reports.stockMovement(sc, {
      ...(q.from ? { from: q.from } : {}),
      ...(q.to ? { to: q.to } : {}),
      ...(q.q ? { q: q.q } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
    })
  }

  /**
   * Lợi nhuận: cùng số liệu với báo cáo bán hàng. Theo hàng / nhóm hàng = "Báo cáo hàng hóa · Lợi nhuận"; theo thời gian /
   * chi nhánh / nhân viên = "Báo cáo bán hàng · Lợi nhuận" (CR-050). Giá vốn vẫn cần cost.view.
   */
  @Get('profit')
  @BranchScope()
  async profit(@CurrentAuth() a: AuthContext, @Query() q: SalesQuery) {
    const g = q.groupBy ?? 'product'
    const sc = await this.reports.scope(
      a,
      g === 'product' || g === 'category' ? 'report.product.profit' : 'report.sales.profit',
      q.branchIds,
    )
    return this.reports.sales(sc, {
      ...(q.from ? { from: q.from } : {}),
      ...(q.to ? { to: q.to } : {}),
      groupBy: g,
      ...(q.q?.trim() ? { q: q.q.trim() } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
    })
  }

  /** KV-068: kết quả kinh doanh (tài chính) theo tháng / quý / năm. */
  @Get('business-result')
  @BranchScope()
  async businessResult(@CurrentAuth() a: AuthContext, @Query() q: BusinessResultQuery) {
    const sc = await this.reports.scope(a, 'report.finance.view', q.branchIds)
    return this.reports.businessResult(sc, {
      ...(q.from ? { from: q.from } : {}),
      ...(q.to ? { to: q.to } : {}),
      ...(q.period ? { period: q.period } : {}),
    })
  }

  /** KV-067: công nợ theo kỳ — nợ đầu kỳ, ghi tăng, ghi giảm, nợ cuối kỳ từng khách / NCC. */
  @Get('partner-debt')
  @BranchScope()
  async partnerDebt(@CurrentAuth() a: AuthContext, @Query() q: PartnerDebtQuery) {
    const partnerType = q.partnerType ?? 'CUSTOMER'
    const sc = await this.reports.scope(
      a,
      partnerType === 'CUSTOMER' ? 'report.customer.debt' : 'report.supplier.debt',
      q.branchIds,
    )
    return this.reports.partnerDebt(sc, {
      partnerType,
      ...(q.from ? { from: q.from } : {}),
      ...(q.to ? { to: q.to } : {}),
      ...(q.q?.trim() ? { q: q.q.trim() } : {}),
      ...(q.groupId ? { groupId: q.groupId } : {}),
    })
  }

  /** KV-067: bán hàng theo khách. Không có quyền xem giao dịch của nhân viên khác → chỉ hóa đơn mình bán (CR-059). */
  @Get('customer-sales')
  @BranchScope()
  async customerSales(@CurrentAuth() a: AuthContext, @Query() q: PeriodQuery) {
    const sc = await this.reports.scope(a, 'report.customer.sales', q.branchIds)
    const mine = (await this.reports.seesOtherStaff(a, sc)) ? undefined : a.userId
    return this.reports.customerSales(
      sc,
      {
        ...(q.from ? { from: q.from } : {}),
        ...(q.to ? { to: q.to } : {}),
        ...(q.groupId ? { groupId: q.groupId } : {}),
      },
      mine,
    )
  }

  /** KV-067: nhập hàng theo NCC. Số tiền chỉ trả khi xem được giá nhập ở mọi chi nhánh (CR-060). */
  @Get('supplier-purchases')
  @BranchScope()
  async supplierPurchases(@CurrentAuth() a: AuthContext, @Query() q: PeriodQuery) {
    const sc = await this.reports.scope(a, 'report.supplier.purchase', q.branchIds)
    return this.reports.supplierPurchases(
      sc,
      {
        ...(q.from ? { from: q.from } : {}),
        ...(q.to ? { to: q.to } : {}),
        ...(q.groupId ? { groupId: q.groupId } : {}),
      },
      await this.reports.seesPurchasePrices(a, sc),
    )
  }

  /**
   * KV-066 / KV-067: hàng theo khách / nhân viên / NCC. Quyền theo chiều: khách `report.customer.sales`, nhân viên
   * `report.sales.staff`, NCC `report.supplier.purchase` (số tiền theo quyền xem giá nhập — CR-060).
   */
  @Get('partner-products')
  @BranchScope()
  async partnerProducts(@CurrentAuth() a: AuthContext, @Query() q: PartnerProductsQuery) {
    const dim = q.dim ?? 'customer'
    const sc = await this.reports.scope(
      a,
      dim === 'customer'
        ? 'report.customer.sales'
        : dim === 'staff'
          ? 'report.sales.staff'
          : 'report.supplier.purchase',
      q.branchIds,
    )
    const supplier = dim === 'supplier'
    const mine = supplier || (await this.reports.seesOtherStaff(a, sc)) ? undefined : a.userId
    return this.reports.partnerProducts(
      sc,
      {
        dim,
        ...(q.from ? { from: q.from } : {}),
        ...(q.to ? { to: q.to } : {}),
        ...(q.q?.trim() ? { q: q.q.trim() } : {}),
        ...(q.partnerId ? { partnerId: q.partnerId } : {}),
        ...(q.groupId ? { groupId: q.groupId } : {}),
        ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      },
      { ...(mine ? { mine } : {}), prices: supplier ? await this.reports.seesPurchasePrices(a, sc) : true },
    )
  }
}
