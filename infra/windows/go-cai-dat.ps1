# TM2 — Gỡ cài bản Windows: xóa dịch vụ, lịch sao lưu, tường lửa, lối tắt. Dữ liệu GIỮ NGUYÊN, trừ khi có -XoaDuLieu.
#   powershell -ExecutionPolicy Bypass -File C:\KiotDVNN\go-cai-dat.ps1 [-XoaDuLieu]
param(
  [string]$Goc = 'C:\KiotDVNN',
  [string]$DuLieu = 'C:\KiotDVNN-DuLieu',
  [switch]$XoaDuLieu,
  [switch]$KhongHoi
)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

foreach ($id in @('KiotDVNN-DuongHam', 'KiotDVNN-CongVao', 'KiotDVNN-MayChu')) {
  if (Get-Service $id -ErrorAction SilentlyContinue) {
    Stop-Service $id -Force -ErrorAction SilentlyContinue
    if (Test-Path "$DuLieu\dich-vu\$id.exe") { & "$DuLieu\dich-vu\$id.exe" uninstall | Out-Null } else { & sc.exe delete $id | Out-Null }
  }
}
if (Get-Service KiotDVNN-CSDL -ErrorAction SilentlyContinue) {
  Stop-Service KiotDVNN-CSDL -Force -ErrorAction SilentlyContinue
  & "$Goc\runtime\pgsql\bin\pg_ctl.exe" unregister -N KiotDVNN-CSDL | Out-Null
}
Unregister-ScheduledTask -TaskName 'KiotDVNN-SaoLuu' -Confirm:$false -ErrorAction SilentlyContinue
Get-NetFirewallRule -DisplayName 'Kiot DVNN - *' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
$desk = [Environment]::GetFolderPath('CommonDesktopDirectory')
Remove-Item "$desk\Quản lý bán hàng.url", "$desk\Bán hàng.url" -Force -ErrorAction SilentlyContinue

if ($XoaDuLieu) {
  $ok = $KhongHoi
  if (-not $ok) { $ok = (Read-Host "XÓA HẲN toàn bộ dữ liệu bán hàng ở $DuLieu? Gõ XOA HET để xóa") -eq 'XOA HET' }
  if ($ok) { Remove-Item $DuLieu -Recurse -Force; Write-Host "Đã xóa $DuLieu" }
} else {
  Write-Host "Dữ liệu vẫn ở $DuLieu (cài lại sẽ dùng tiếp)."
}
Write-Host "✔ Đã gỡ dịch vụ. Có thể xóa thư mục chương trình $Goc." -ForegroundColor Green
