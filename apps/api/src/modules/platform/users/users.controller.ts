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
  ArrayMaxSize,
  IsArray,
  IsBoolean,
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
  MinLength,
  ValidateNested,
} from 'class-validator'
import { DB_POOL, type DbPool, withTx } from '../../../db.provider'
import type { AuthContext } from '../auth/context'
import { CurrentAuth, RequirePermission } from '../auth/decorators'
import { IsUuidStr, UuidPipe, validationExceptionFactory, Trim } from '../common/validation'
import { UsersService } from './users.service'

class OverrideDto {
  @ApiProperty() @IsString() key!: string
  @ApiProperty() @IsBoolean() granted!: boolean
}
export class BranchRoleDtoIn {
  @ApiProperty() @IsUuidStr() branchId!: string
  @ApiProperty() @IsUuidStr() roleId!: string
  @ApiPropertyOptional({ type: [OverrideDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OverrideDto)
  overrides?: OverrideDto[]
}
class CreateUserDto {
  @ApiProperty()
  @Matches(/^[A-Za-z0-9._-]{3,50}$/, { message: 'Tên đăng nhập 3–50 ký tự: chữ, số, . _ -' })
  username!: string
  @ApiProperty() @IsString() @MinLength(8) @MaxLength(200) password!: string
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) displayName!: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^[0-9+ ]{8,15}$/) phone?: string
  @ApiPropertyOptional() @IsOptional() @IsEmail() email?: string
  @ApiProperty({ type: [BranchRoleDtoIn] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BranchRoleDtoIn)
  branchRoles!: BranchRoleDtoIn[]
}
class UpdateUserDto {
  @ApiPropertyOptional() @IsOptional() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) displayName?: string
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @Matches(/^[0-9+ ]{8,15}$/) phone?:
    string | null
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsEmail() email?: string | null
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(8) @MaxLength(200) password?: string
}
class CopyUserDto {
  @ApiProperty() @Matches(/^[A-Za-z0-9._-]{3,50}$/) username!: string
  @ApiProperty() @IsString() @MinLength(8) @MaxLength(200) password!: string
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) displayName!: string
}
export class AccessWindowDto {
  @ApiProperty({ description: '1 = Thứ Hai … 7 = Chủ nhật' }) @IsInt() @Min(1) @Max(7) weekday!: number
  @ApiProperty({ example: '07:00' }) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) startTime!: string
  @ApiProperty({ example: '22:00' }) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) endTime!: string
}
class ProductGroupsDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUuidStr({ each: true })
  categoryIds!: string[]
}

class CustomerStaffDto {
  @ApiProperty({ type: [String], description: 'Trống = Tất cả nhân viên' })
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUuidStr({ each: true })
  userIds!: string[]
}
class UserListQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() branchId?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() roleId?: string
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}

const arrayOf = <T>(items: new () => T) =>
  new ParseArrayPipe({
    items,
    whitelist: true,
    forbidNonWhitelisted: true,
    exceptionFactory: validationExceptionFactory as never,
  })

@ApiTags('platform/users')
@ApiBearerAuth()
@Controller('api/v1/platform/users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  @Get()
  @RequirePermission('platform.user.view')
  list(@CurrentAuth() a: AuthContext, @Query() q: UserListQuery) {
    return this.users.list(a, q)
  }

  @Get(':id')
  @RequirePermission('platform.user.view')
  async get(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.users.assertCanView(a, id)
    return this.users.get(id)
  }

  @Post()
  @RequirePermission('platform.user.create')
  async create(@CurrentAuth() a: AuthContext, @Body() b: CreateUserDto) {
    const id = await withTx(this.pool, (tx) => this.users.create(tx, a, b))
    return this.users.get(id)
  }

  @Put(':id')
  @RequirePermission('platform.user.update')
  async update(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: UpdateUserDto) {
    await withTx(this.pool, (tx) => this.users.update(tx, a, id, b))
    return this.users.get(id)
  }

  @Post(':id/copy')
  @RequirePermission('platform.user.create')
  async copy(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: CopyUserDto) {
    const nid = await withTx(this.pool, (tx) => this.users.copy(tx, a, id, b))
    return this.users.get(nid)
  }

  @Post(':id/deactivate')
  @RequirePermission('platform.user.update')
  @HttpCode(200)
  async deactivate(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await withTx(this.pool, (tx) => this.users.setStatus(tx, a, id, 'INACTIVE'))
    return this.users.get(id)
  }

  @Post(':id/activate')
  @RequirePermission('platform.user.update')
  @HttpCode(200)
  async activate(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await withTx(this.pool, (tx) => this.users.setStatus(tx, a, id, 'ACTIVE'))
    return this.users.get(id)
  }

  @Delete(':id')
  @RequirePermission('platform.user.delete')
  @HttpCode(204)
  async remove(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await withTx(this.pool, (tx) => this.users.remove(tx, a, id))
  }

  /** Thay vai trò theo chi nhánh → người đó bị đăng xuất (01 A1). */
  @Put(':id/branch-roles')
  @RequirePermission('platform.user.permission')
  @ApiBody({ type: [BranchRoleDtoIn] })
  async branchRoles(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body(arrayOf(BranchRoleDtoIn)) b: BranchRoleDtoIn[],
  ) {
    await withTx(this.pool, (tx) => this.users.setBranchRoles(tx, a, id, b))
    return this.users.get(id)
  }

  @Put(':id/access-windows')
  @RequirePermission('platform.user.permission')
  @ApiBody({ type: [AccessWindowDto] })
  async accessWindows(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body(arrayOf(AccessWindowDto)) b: AccessWindowDto[],
  ) {
    await withTx(this.pool, (tx) => this.users.setAccessWindows(tx, a, id, b))
    return this.users.get(id)
  }

  @Put(':id/product-groups')
  @RequirePermission('platform.user.permission')
  async productGroups(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: ProductGroupsDto,
  ) {
    await withTx(this.pool, (tx) => this.users.setProductGroups(tx, a, id, b.categoryIds))
    return this.users.get(id)
  }

  /** CR-050: tab "Phân quyền khác" — xem khách do những nhân viên nào phụ trách (trống = Tất cả). */
  @Put(':id/customer-staff')
  @RequirePermission('platform.user.permission')
  async customerStaff(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: CustomerStaffDto,
  ) {
    await withTx(this.pool, (tx) => this.users.setCustomerStaff(tx, a, id, b.userIds))
    return this.users.get(id)
  }

  /** CR-040: nơi tài khoản đăng nhập (trang quản lý / màn hình bán) — thay màn hình Máy bán hàng. */
  @Get(':id/sessions')
  @RequirePermission('platform.user.view')
  async sessions(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return { items: await this.users.sessions(a, id), nextCursor: null }
  }

  @Post(':id/sessions/:sid/revoke')
  @RequirePermission('platform.user.update')
  @HttpCode(200)
  async revokeSession(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Param('sid', UuidPipe) sid: string,
  ) {
    const n = await withTx(this.pool, (tx) => this.users.revokeSessions(tx, a, id, sid))
    return { revoked: n }
  }

  @Post(':id/sessions/revoke-all')
  @RequirePermission('platform.user.update')
  @HttpCode(200)
  async revokeAllSessions(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const n = await withTx(this.pool, (tx) => this.users.revokeSessions(tx, a, id, null))
    return { revoked: n }
  }
}
