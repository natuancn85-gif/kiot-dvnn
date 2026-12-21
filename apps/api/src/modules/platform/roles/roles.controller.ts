import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { ArrayMaxSize, IsArray, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator'
import { DB_POOL, type DbPool, withTx } from '../../../db.provider'
import type { AuthContext } from '../auth/context'
import { CurrentAuth, RequirePermission } from '../auth/decorators'
import { UuidPipe, Trim } from '../common/validation'
import { permissionTree } from '../permissions/permission-tree'
import { RolesService } from './roles.service'

class CreateRoleDto {
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  permissions!: string[]
}
class UpdateRoleDto {
  @ApiPropertyOptional() @IsOptional() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name?: string
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  permissions?: string[]
}

@ApiTags('platform/roles')
@ApiBearerAuth()
@Controller('api/v1/platform')
export class RolesController {
  constructor(
    private readonly roles: RolesService,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  @Get('permissions')
  @RequirePermission('platform.role.view')
  permissions() {
    return permissionTree()
  }

  @Get('roles')
  @RequirePermission('platform.role.view')
  async list() {
    return { items: await this.roles.list(), nextCursor: null }
  }

  @Get('roles/:id')
  @RequirePermission('platform.role.view')
  get(@Param('id', UuidPipe) id: string) {
    return this.roles.get(id)
  }

  @Post('roles')
  @RequirePermission('platform.role.create')
  async create(@CurrentAuth() a: AuthContext, @Body() b: CreateRoleDto) {
    const id = await withTx(this.pool, (tx) => this.roles.create(tx, a, b))
    return this.roles.get(id)
  }

  @Put('roles/:id')
  @RequirePermission('platform.role.update')
  async update(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: UpdateRoleDto) {
    await withTx(this.pool, (tx) => this.roles.update(tx, a, id, b))
    return this.roles.get(id)
  }

  @Delete('roles/:id')
  @RequirePermission('platform.role.delete')
  @HttpCode(204)
  async remove(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await withTx(this.pool, (tx) => this.roles.remove(tx, a, id))
  }
}
