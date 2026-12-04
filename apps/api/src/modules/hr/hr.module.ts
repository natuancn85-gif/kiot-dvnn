import { Module } from '@nestjs/common'
import { CashbookModule } from '../cashbook'
import { PlatformModule } from '../platform'
import { CommissionService } from './commission.service'
import { EmployeesService } from './employees.service'
import { HrController } from './hr.controller'
import { PayrollService } from './payroll.service'
import { TimekeepingService } from './timekeeping.service'

/** Nhân viên (NV1 — CR-038): hồ sơ, ca / lịch / chấm công, hoa hồng, bảng lương + trả lương qua sổ quỹ. */
@Module({
  imports: [PlatformModule, CashbookModule],
  controllers: [HrController],
  providers: [EmployeesService, TimekeepingService, CommissionService, PayrollService],
  exports: [EmployeesService, PayrollService],
})
export class HrModule {}
