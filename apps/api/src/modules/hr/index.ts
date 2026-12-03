/** Giao diện công khai của module hr — Nhân viên (NV1 — CR-038). Module khác CHỈ import từ file này. */
export { HrModule } from './hr.module'
export { EmployeesService, type EmployeeDto } from './employees.service'
export { PayrollService, type PaysheetDto, type PayslipDto } from './payroll.service'
