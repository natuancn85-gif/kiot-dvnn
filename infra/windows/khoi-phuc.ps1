# TM2 — Khôi phục CSDL từ 1 bản sao lưu (.dump do sao-luu.ps1 tạo). Chạy bằng quyền quản trị:
#   powershell -ExecutionPolicy Bypass -File C:\KiotDVNN\khoi-phuc.ps1 -File D:\KiotDVNN-SaoLuu\kiot-20261205-1400.dump
# Trước khi khôi phục, tự sao lưu dữ liệu hiện tại (phòng chọn nhầm file).
param(
  [Parameter(Mandatory = $true)][string]$File,
  [string]$Goc = 'C:\KiotDVNN',
  [string]$DuLieu = 'C:\KiotDVNN-DuLieu',
  [switch]$KhongHoi
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$CONG_CSDL = 5433
$pgBin = "$Goc\runtime\pgsql\bin"
if (-not (Test-Path $File)) { throw "Không thấy file $File" }
$ch = Get-Content "$DuLieu\cau-hinh.json" -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $KhongHoi) {
  $x = Read-Host "Dữ liệu hiện tại sẽ bị thay bằng bản $([IO.Path]::GetFileName($File)). Gõ DONG Y để tiếp tục"
  if ($x -ne 'DONG Y') { Write-Host 'Đã hủy.'; exit 1 }
}

Write-Host '▸ Sao lưu dữ liệu hiện tại trước'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$Goc\sao-luu.ps1" -Goc $Goc -DuLieu $DuLieu
if ($LASTEXITCODE -ne 0) { throw "Không sao lưu được dữ liệu hiện tại — xem $DuLieu\nhat-ky\sao-luu.log" }

Write-Host '▸ Dừng máy chủ app'
Stop-Service KiotDVNN-CongVao -Force -ErrorAction SilentlyContinue
Stop-Service KiotDVNN-MayChu -Force

$env:PGPASSWORD = $ch.matKhauCsdl
$ErrorActionPreference = 'Continue'
try {
  Write-Host '▸ Khôi phục'
  & "$pgBin\psql.exe" -h 127.0.0.1 -p $CONG_CSDL -U postgres -d postgres -v ON_ERROR_STOP=1 `
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='kiot' AND pid <> pg_backend_pid()" `
    -c 'DROP DATABASE IF EXISTS kiot' -c "CREATE DATABASE kiot ENCODING 'UTF8' TEMPLATE template0" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Không tạo lại được CSDL' }
  & "$pgBin\pg_restore.exe" -h 127.0.0.1 -p $CONG_CSDL -U postgres -d kiot --no-owner --exit-on-error $File
  if ($LASTEXITCODE -ne 0) { throw 'Khôi phục lỗi' }
} finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
$ErrorActionPreference = 'Stop'

Write-Host '▸ Cập nhật bảng + quyền'
Push-Location $Goc
try {
  $env:DATABASE_URL = "postgres://postgres:$($ch.matKhauCsdl)@127.0.0.1:$CONG_CSDL/kiot"
  & "$Goc\runtime\node\node.exe" app\migrate.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Cập nhật bảng lỗi' }
  $env:APP_DB_PASSWORD = $ch.matKhauApp
  $env:QUYEN_SQL = "$Goc\quyen.sql"
  & "$Goc\runtime\node\node.exe" app\sau-migrate.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Cấp quyền lỗi' }
} finally {
  Remove-Item Env:DATABASE_URL, Env:APP_DB_PASSWORD, Env:QUYEN_SQL -ErrorAction SilentlyContinue
  Pop-Location
}
Start-Service KiotDVNN-MayChu
Start-Service KiotDVNN-CongVao
if (Get-Service KiotDVNN-DuongHam -ErrorAction SilentlyContinue) { Start-Service KiotDVNN-DuongHam -ErrorAction SilentlyContinue }
Write-Host '✔ Đã khôi phục. Các máy bán đang offline sẽ tự gửi lại hóa đơn chưa gửi.' -ForegroundColor Green
