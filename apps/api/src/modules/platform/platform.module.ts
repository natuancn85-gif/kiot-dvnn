import { Module } from '@nestjs/common'
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core'
import { AuditController } from './audit/audit.controller'
import { AuditService } from './audit/audit.service'
import { AccessGuard } from './auth/access.guard'
import { AuthController } from './auth/auth.controller'
import { AuthService } from './auth/auth.service'
import { BranchHooks } from './branches/branch-hooks'
import { BranchesController } from './branches/branches.controller'
import { BranchesService } from './branches/branches.service'
import { ErrorFilter } from './common/error.filter'
import { CodeCountersController, InvariantsController } from './cost/invariants.controller'
import { InvariantsService } from './cost/invariants.service'
import { RecalcRuntime } from './cost/recalc-runtime'
import { TxnTimeController } from './cost/txn-time.controller'
import { createValidationPipe } from './common/validation'
import { POSTING_ENGINE, postingEngineProvider } from './engine/engine.provider'
import { PlatformCancelPolicy, PlatformCodes, PlatformShiftProvider } from './engine/providers'
import { EventBus } from './notifications/event-bus'
import { NotificationService } from './notifications/notification.service'
import { NotificationsController } from './notifications/notifications.controller'
import { OutboxRuntime } from './notifications/outbox-runtime'
import { PermissionService } from './permissions/permission.service'
import { PrintTemplatesController } from './print-templates/print-templates.controller'
import { RolesController } from './roles/roles.controller'
import { RolesService } from './roles/roles.service'
import { SettingsController } from './settings/settings.controller'
import { SettingsService } from './settings/settings.service'
import { UsersController } from './users/users.controller'
import { UsersService } from './users/users.service'

/**
 * Nền tảng (S05): đăng nhập, quyền, chi nhánh/kho/máy bán, thiết lập, nhật ký, thông báo, mẫu in,
 * đổi thời gian chứng từ + worker tính lại giá vốn + kiểm bất biến (S18),
 * và PostingEngine dùng chung (cài nhà cung cấp dịch vụ của platform). Guard/pipe/filter toàn cục đăng ký ở đây.
 */
@Module({
  controllers: [
    AuthController,
    UsersController,
    RolesController,
    BranchesController,
    SettingsController,
    AuditController,
    NotificationsController,
    PrintTemplatesController,
    TxnTimeController,
    InvariantsController,
    CodeCountersController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_PIPE, useFactory: createValidationPipe },
    { provide: APP_FILTER, useClass: ErrorFilter },
    AuditService,
    AuthService,
    PermissionService,
    UsersService,
    RolesService,
    BranchesService,
    BranchHooks,
    SettingsService,
    EventBus,
    NotificationService,
    OutboxRuntime,
    PlatformCodes,
    PlatformCancelPolicy,
    PlatformShiftProvider,
    postingEngineProvider,
    InvariantsService,
    RecalcRuntime,
  ],
  exports: [
    AuditService,
    PermissionService,
    BranchHooks,
    BranchesService,
    SettingsService,
    EventBus,
    NotificationService,
    PlatformCodes,
    PlatformCancelPolicy,
    PlatformShiftProvider,
    POSTING_ENGINE,
  ],
})
export class PlatformModule {}
