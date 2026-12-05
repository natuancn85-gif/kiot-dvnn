import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { IsIn, IsOptional, IsString, Matches } from 'class-validator'
import type { AuthContext } from '../auth/context'
import { CurrentAuth } from '../auth/decorators'
import { UuidPipe } from '../common/validation'
import { NotificationService } from './notification.service'

class NotificationQuery {
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) unread?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
  @ApiPropertyOptional({ description: 'Chỉ 1 loại thông báo (vd. doc.cancelled — CR-054)' })
  @IsOptional()
  @Matches(/^[a-zA-Z_.,]{1,120}$/)
  template?: string
}

@ApiTags('platform/notifications')
@ApiBearerAuth()
@Controller('api/v1/platform/notifications')
export class NotificationsController {
  constructor(private readonly n: NotificationService) {}

  @Get()
  list(@CurrentAuth() a: AuthContext, @Query() q: NotificationQuery) {
    return this.n.list(a.userId, {
      unread: q.unread === 'true',
      cursor: q.cursor,
      limit: q.limit,
      template: q.template,
    })
  }

  @Post('read-all')
  @HttpCode(204)
  async readAll(@CurrentAuth() a: AuthContext) {
    await this.n.markRead(a.userId)
  }

  @Post(':id/read')
  @HttpCode(204)
  async read(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.n.markRead(a.userId, id, a.isOwner)
  }
}
