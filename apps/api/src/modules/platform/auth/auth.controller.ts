import { Body, Controller, Get, HttpCode, Inject, Post, Req } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { IsNotEmpty, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator'
import { AuthService } from './auth.service'
import { type ApiRequest, type AuthContext, clientIp, header } from './context'
import { AllowWithout2fa, CurrentAuth, Public, owner2faRequired } from './decorators'
import { DB_POOL, type DbPool } from '../../../db.provider'

class LoginDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) username!: string
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) password!: string
  @ApiPropertyOptional({ description: 'Mã máy bán (POS) M001…' })
  @IsOptional()
  @Matches(/^M[0-9]{3,5}$/)
  deviceCode?: string
  @ApiPropertyOptional({ description: 'Mã 2FA 6 số' }) @IsOptional() @Matches(/^\d{6}$/) otp?: string
}
class RefreshDto {
  @ApiProperty() @IsString() @IsNotEmpty() refreshToken!: string
}
class ChangePasswordDto {
  @ApiProperty() @IsString() @IsNotEmpty() currentPassword!: string
  @ApiProperty() @IsString() @MinLength(8) @MaxLength(200) newPassword!: string
}
class PosSessionDto {
  @ApiProperty({ description: 'Mã cài đặt do máy bán tự sinh (uuid), lưu trên trình duyệt' })
  @IsUUID()
  installId!: string
  @ApiProperty({ description: 'Chi nhánh muốn bán' }) @IsUUID() branchId!: string
  @ApiPropertyOptional({ description: 'Tên máy khi tự đăng ký lần đầu' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceName?: string
}
class HandoffExchangeDto extends PosSessionDto {
  @ApiProperty({ description: 'Vé chuyển phiên từ trang quản lý (POST /auth/handoff)' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  handoffToken!: string
}
class OtpDto {
  @ApiProperty() @Matches(/^\d{6}$/) code!: string
}

@ApiTags('platform/auth')
@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  @Public()
  @Post('api/v1/auth/login')
  @HttpCode(200)
  login(@Body() b: LoginDto, @Req() req: ApiRequest) {
    return this.auth.login(b, { ip: clientIp(req), userAgent: header(req, 'user-agent') })
  }

  @Public()
  @Post('api/v1/auth/refresh')
  @HttpCode(200)
  refresh(@Body() b: RefreshDto) {
    return this.auth.refresh(b.refreshToken)
  }

  /** Vé 60 giây để mở màn hình bán hàng mà không đăng nhập lại (KV01). */
  @ApiBearerAuth()
  @Post('api/v1/auth/handoff')
  @HttpCode(200)
  handoff(@CurrentAuth() a: AuthContext) {
    return this.auth.handoff(a)
  }

  /**
   * Phiên máy bán (KV01) cho người đang đăng nhập ở máy bán (vừa đăng nhập bằng mật khẩu, hoặc đổi chi nhánh tại chỗ):
   * trả phiên mới gắn máy tự đăng ký ở chi nhánh được chọn; phiên hiện tại bị đóng.
   */
  @ApiBearerAuth()
  @Post('api/v1/auth/pos-session')
  @HttpCode(200)
  posSession(@CurrentAuth() a: AuthContext, @Body() b: PosSessionDto, @Req() req: ApiRequest) {
    return this.auth.posSession(
      { installId: b.installId, branchId: b.branchId, deviceName: b.deviceName },
      a,
      { ip: clientIp(req), userAgent: header(req, 'user-agent') },
    )
  }

  /** Đổi vé chuyển phiên (từ trang quản lý) lấy phiên máy bán — không cần mật khẩu, không cần mã máy (KV01). */
  @Public()
  @Post('api/v1/auth/handoff/exchange')
  @HttpCode(200)
  exchange(@Body() b: HandoffExchangeDto, @Req() req: ApiRequest) {
    return this.auth.posSession(b, null, { ip: clientIp(req), userAgent: header(req, 'user-agent') })
  }

  @ApiBearerAuth()
  @Post('api/v1/auth/logout')
  @AllowWithout2fa()
  @HttpCode(204)
  async logout(@CurrentAuth() a: AuthContext) {
    await this.auth.logout(a)
  }

  /** Người dùng + chi nhánh làm việc + quyền ở chi nhánh đang chọn (X-Branch-Id, nếu có). */
  @ApiBearerAuth()
  @Get('api/v1/auth/me')
  @AllowWithout2fa()
  async me(@CurrentAuth() a: AuthContext) {
    const u = (
      await this.pool.query(
        `SELECT id, username, display_name, phone, email, is_owner, two_factor_secret FROM users WHERE id = $1`,
        [a.userId],
      )
    ).rows[0]
    const secret: string | null = u.two_factor_secret
    return {
      user: {
        id: u.id,
        username: u.username,
        displayName: u.display_name,
        phone: u.phone,
        email: u.email,
        isOwner: u.is_owner,
        twoFactorEnabled: !!secret && !secret.startsWith('pending:'),
      },
      /** S21: Chủ cửa hàng chưa bật 2FA mà máy chủ bắt buộc → giao diện chỉ mở trang Tài khoản. */
      twoFactorRequired: u.is_owner && owner2faRequired() && !(!!secret && !secret.startsWith('pending:')),
      branches: await this.auth.branchesOf(a.userId, a.isOwner),
      branchId: a.branchId ?? null,
      deviceId: a.deviceId ?? null,
      permissions: [...a.permissions].sort(),
    }
  }

  @ApiBearerAuth()
  @Post('api/v1/auth/2fa/setup')
  @AllowWithout2fa()
  @HttpCode(200)
  setup2fa(@CurrentAuth() a: AuthContext) {
    return this.auth.setup2fa(a)
  }

  @ApiBearerAuth()
  @Post('api/v1/auth/2fa/verify')
  @AllowWithout2fa()
  @HttpCode(200)
  verify2fa(@CurrentAuth() a: AuthContext, @Body() b: OtpDto) {
    return this.auth.verify2fa(a, b.code)
  }

  /** Tự đổi mật khẩu (mọi người đã đăng nhập). */
  @ApiBearerAuth()
  @Post('api/v1/auth/password')
  @AllowWithout2fa()
  @HttpCode(204)
  async changePassword(@CurrentAuth() a: AuthContext, @Body() b: ChangePasswordDto) {
    await this.auth.changePassword(a, b.currentPassword, b.newPassword)
  }
}
