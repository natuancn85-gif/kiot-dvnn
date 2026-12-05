# TM2 — Bộ cài bản Windows (1 máy chủ ở cửa hàng, không Docker). Chạy bằng CaiDat.cmd (tự xin quyền quản trị).
# Cài mới: chép chương trình vào C:\KiotDVNN, tạo CSDL ở C:\KiotDVNN-DuLieu, tạo cửa hàng + tài khoản chủ, cài dịch vụ tự chạy.
# Chạy lại trên máy đã cài (bản mới) = CẬP NHẬT: dừng dịch vụ, chép bản mới, cập nhật bảng, chạy lại — dữ liệu giữ nguyên.
param(
  [string]$TenChiNhanh = '',
  [int]$CongQuanLy = 8080,
  [int]$CongBanHang = 8081,
  [string]$Goc = 'C:\KiotDVNN',
  [string]$DuLieu = 'C:\KiotDVNN-DuLieu',
  [switch]$KhongHoi
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

. "$PSScriptRoot\chung.ps1"

# ---------------------------------------------------------------------------------------------------------------
$laQuanTri = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $laQuanTri) { Loi 'Cần chạy bằng quyền quản trị (bấm chuột phải CaiDat.cmd → Run as administrator).' }
if (-not [Environment]::Is64BitOperatingSystem) { Loi 'Cần Windows 64-bit.' }
$ban = [Environment]::OSVersion.Version
if ($ban.Major -lt 10) { Loi 'Cần Windows 10 hoặc 11.' }

$Nguon = $PSScriptRoot
$phienBan = (Get-Content "$Nguon\PHIEN-BAN.txt" -ErrorAction SilentlyContinue | Select-Object -First 1)
Write-Host "Kiot DVNN — cài đặt bản $phienBan" -ForegroundColor Green

New-Item -ItemType Directory -Force -Path $DuLieu, "$DuLieu\nhat-ky", "$DuLieu\sao-luu", "$DuLieu\anh", "$DuLieu\dich-vu" | Out-Null
KhoaThuMuc $DuLieu
$fileCauHinh = "$DuLieu\cau-hinh.json"
$caiMoi = -not (Test-Path "$DuLieu\pgdata\PG_VERSION")
Ghi "Bắt đầu cài bản $phienBan (cài mới: $caiMoi)"

# Ổ đĩa còn trống
$o = Get-PSDrive -Name ($DuLieu.Substring(0, 1))
if ($o.Free -lt 3GB) { Loi "Ổ $($o.Name): chỉ còn $([math]::Round($o.Free / 1GB, 1)) GB — cần ít nhất 3 GB trống." }

# ---------------------------------------------------------------------------------------------------------------
if (Test-Path $fileCauHinh) {
  $ch = Get-Content $fileCauHinh -Raw -Encoding UTF8 | ConvertFrom-Json
} else {
  if (-not $caiMoi) { Loi "Có dữ liệu cũ ở $DuLieu\pgdata nhưng thiếu cau-hinh.json — không cài đè. Gọi kỹ thuật." }
  foreach ($c in @($CONG_CSDL, $CONG_APP, $CongQuanLy, $CongBanHang)) {
    if (CongDangDung $c) { Loi "Cổng $c đang có chương trình khác dùng. Tắt chương trình đó hoặc chạy lại với -CongQuanLy / -CongBanHang khác." }
  }
  if (-not $TenChiNhanh) {
    if ($KhongHoi) { $TenChiNhanh = 'Chi nhánh 1' }
    else {
      $TenChiNhanh = Read-Host 'Tên cửa hàng / chi nhánh đầu tiên (Enter = "Chi nhánh 1")'
      if (-not $TenChiNhanh) { $TenChiNhanh = 'Chi nhánh 1' }
    }
  }
  $ch = [pscustomobject]@{
    matKhauCsdl   = NgauNhien 24
    matKhauApp    = NgauNhien 24
    jwtSecret     = NgauNhienBase64 48
    secretBoxKey  = NgauNhienBase64 32
    congQuanLy    = $CongQuanLy
    congBanHang   = $CongBanHang
    tenChiNhanh   = $TenChiNhanh
    ngayCai       = (Get-Date -Format s)
  }
  # Ghi cấu hình TRƯỚC khi tạo CSDL: mất file này = mất mật khẩu CSDL.
  $ch | ConvertTo-Json | Set-Content -Path $fileCauHinh -Encoding UTF8
}

# ---------------------------------------------------------------------------------------------------------------
Buoc 'Chép chương trình'
DungDichVu $DV_DUONG_HAM
DungDichVu $DV_CONG
DungDichVu $DV_APP
DungDichVu $DV_CSDL   # postgres.exe đang chạy từ $Goc\runtime → phải dừng mới chép đè được
if ($Nguon.TrimEnd('\') -ne $Goc.TrimEnd('\')) {
  New-Item -ItemType Directory -Force -Path $Goc | Out-Null
  & "$env:SystemRoot\System32\robocopy.exe" $Nguon $Goc /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2 /XD 'pgdata' | Out-Null
  if ($LASTEXITCODE -ge 8) { Loi "Chép chương trình vào $Goc lỗi (robocopy mã $LASTEXITCODE)." }
}
$node = "$Goc\runtime\node\node.exe"
$pgBin = "$Goc\runtime\pgsql\bin"
foreach ($f in @($node, "$pgBin\pg_ctl.exe", "$Goc\runtime\caddy\caddy.exe", "$Goc\runtime\winsw\WinSW-x64.exe", "$Goc\app\api.mjs")) {
  if (-not (Test-Path $f)) { Loi "Thiếu file $f — bộ cài không đủ, tải lại." }
}

# ---------------------------------------------------------------------------------------------------------------
Buoc 'Cơ sở dữ liệu (PostgreSQL)'
$pgData = "$DuLieu\pgdata"
if ($caiMoi) {
  # initdb chạy bằng quyền đã hạ (nhóm Administrators bị bỏ) → cấp riêng cho người đang cài: đi qua thư mục dữ liệu + toàn quyền pgdata.
  $toi = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  New-Item -ItemType Directory -Force -Path $pgData | Out-Null
  Chay "$env:SystemRoot\System32\icacls.exe" @($DuLieu, '/grant', "*$($toi):RX", '/Q') | Out-Null
  Chay "$env:SystemRoot\System32\icacls.exe" @($pgData, '/grant', "*$($toi):(OI)(CI)F", '/Q') | Out-Null
  $pw = "$env:TEMP\kiot-pw-$(NgauNhien 6).txt"
  Set-Content -Path $pw -Value $ch.matKhauCsdl -NoNewline -Encoding ASCII
  try {
    Chay "$pgBin\initdb.exe" @('-D', $pgData, '-U', 'postgres', "--pwfile=$pw", '-E', 'UTF8', '--locale=C',
      '--auth-host=scram-sha-256', '--auth-local=scram-sha-256') | Out-Null
  } finally { Remove-Item $pw -Force -ErrorAction SilentlyContinue }
  # Chỉ nghe trong máy (máy bán khác vào qua cổng vào 8080/8081, không vào thẳng CSDL).
  Add-Content -Path "$pgData\postgresql.conf" -Encoding ASCII -Value @"

# --- Kiot DVNN (TM2) ---
listen_addresses = '127.0.0.1'
port = $CONG_CSDL
timezone = 'Asia/Ho_Chi_Minh'
log_timezone = 'Asia/Ho_Chi_Minh'
shared_buffers = 256MB
effective_cache_size = 1GB
max_connections = 60
logging_collector = on
log_directory = '$($DuLieu.Replace('\', '/'))/nhat-ky'
log_filename = 'csdl-%a.log'
log_truncate_on_rotation = on
log_rotation_age = 1d
log_rotation_size = 0
"@
}
# Dịch vụ CSDL chạy bằng tài khoản NetworkService (không phải quản trị) → cấp quyền thư mục dữ liệu + nhật ký.
Chay "$env:SystemRoot\System32\icacls.exe" @($pgData, '/grant', '*S-1-5-20:(OI)(CI)M', '/T', '/Q') | Out-Null
Chay "$env:SystemRoot\System32\icacls.exe" @("$DuLieu\nhat-ky", '/grant', '*S-1-5-20:(OI)(CI)M', '/Q') | Out-Null
Chay "$env:SystemRoot\System32\icacls.exe" @($DuLieu, '/grant', '*S-1-5-20:RX', '/Q') | Out-Null
if (-not (CoDichVu $DV_CSDL)) {
  Chay "$pgBin\pg_ctl.exe" @('register', '-N', $DV_CSDL, '-U', 'NT AUTHORITY\NetworkService', '-D', $pgData, '-S', 'auto', '-w') | Out-Null
  & "$env:SystemRoot\System32\sc.exe" description $DV_CSDL 'Kiot DVNN - co so du lieu ban hang' | Out-Null
  & "$env:SystemRoot\System32\sc.exe" failure $DV_CSDL reset= 3600 actions= restart/5000/restart/10000/restart/30000 | Out-Null
}
if ((Get-Service $DV_CSDL).Status -ne 'Running') { Start-Service $DV_CSDL }
$sanSang = $false
for ($i = 0; $i -lt 60; $i++) {
  & "$pgBin\pg_isready.exe" -h 127.0.0.1 -p $CONG_CSDL -q
  if ($LASTEXITCODE -eq 0) { $sanSang = $true; break }
  Start-Sleep -Seconds 1
}
if (-not $sanSang) { Loi "CSDL không chạy. Xem nhật ký trong $DuLieu\nhat-ky\csdl-*.log" }

$env:PGPASSWORD = $ch.matKhauCsdl
$coDb = (& "$pgBin\psql.exe" -h 127.0.0.1 -p $CONG_CSDL -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='kiot'") -join ''
if ($coDb.Trim() -ne '1') {
  Chay "$pgBin\psql.exe" @('-h', '127.0.0.1', '-p', "$CONG_CSDL", '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1',
    '-c', "CREATE DATABASE kiot ENCODING 'UTF8' TEMPLATE template0") | Out-Null
}
Remove-Item Env:PGPASSWORD

# ---------------------------------------------------------------------------------------------------------------
Buoc 'Cập nhật bảng dữ liệu'
$urlQuanTri = "postgres://postgres:$($ch.matKhauCsdl)@127.0.0.1:$CONG_CSDL/kiot"
Push-Location $Goc
try {
  $env:DATABASE_URL = $urlQuanTri
  Chay $node @('app\migrate.mjs') | Out-Null
  $env:APP_DB_PASSWORD = $ch.matKhauApp
  $env:QUYEN_SQL = "$Goc\quyen.sql"
  Chay $node @('app\sau-migrate.mjs') | Out-Null

  $kq = Chay $node @('app\khoi-tao.mjs', '--ten-chi-nhanh', $ch.tenChiNhanh)
  $json = ($kq | Where-Object { "$_".StartsWith('{') } | Select-Object -Last 1) | ConvertFrom-Json
} finally {
  Remove-Item Env:DATABASE_URL, Env:APP_DB_PASSWORD, Env:QUYEN_SQL -ErrorAction SilentlyContinue
  Pop-Location
}

# ---------------------------------------------------------------------------------------------------------------
Buoc 'Dịch vụ tự chạy khi bật máy'
$nhatKy = "$DuLieu\nhat-ky"
CaiDichVuMayChu $ch
CaiDichVuCongVao $ch
if (LayCauHinh $ch 'tunnelToken') { CaiDichVuDuongHam $ch }
KhoaThuMuc "$DuLieu\dich-vu"
Start-Service $DV_APP
if (-not (ChoHealth "http://127.0.0.1:$CONG_APP/health" 90)) { Loi "Máy chủ app chưa chạy. Xem nhật ký $nhatKy\$DV_APP.err.log" }
Start-Service $DV_CONG
if (-not (ChoHealth "http://127.0.0.1:$($ch.congQuanLy)/health" 30)) { Loi "Cổng vào chưa chạy. Xem nhật ký $nhatKy\caddy.log" }
if (LayCauHinh $ch 'tunnelToken') { BatDuongHam }

# ---------------------------------------------------------------------------------------------------------------
Buoc 'Thiết lập Windows cho máy chủ cửa hàng'
# Cho máy bán khác trong mạng nội bộ vào (chỉ mạng Riêng tư / Miền — không mở ở mạng Công cộng).
foreach ($r in @(@{ Ten = 'Kiot DVNN - Quan ly'; Cong = $ch.congQuanLy }, @{ Ten = 'Kiot DVNN - Ban hang'; Cong = $ch.congBanHang })) {
  Get-NetFirewallRule -DisplayName $r.Ten -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -DisplayName $r.Ten -Direction Inbound -Protocol TCP -LocalPort $r.Cong -Action Allow `
    -Profile Private, Domain | Out-Null
}
# Mạng đang dùng là "Công cộng" thì máy khác không vào được → chuyển sang "Riêng tư".
Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -eq 'Public' } |
  ForEach-Object { Set-NetConnectionProfile -InterfaceIndex $_.InterfaceIndex -NetworkCategory Private -ErrorAction SilentlyContinue }

# Không ngủ / không ngủ đông khi cắm điện; tắt Khởi động nhanh (Fast Startup làm dịch vụ không khởi động lại sạch).
& powercfg.exe /change standby-timeout-ac 0 | Out-Null
& powercfg.exe /change hibernate-timeout-ac 0 | Out-Null
& powercfg.exe /hibernate off | Out-Null
New-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Power' -Name HiberbootEnabled `
  -Value 0 -PropertyType DWord -Force | Out-Null
# Windows Update: không tự khởi động lại trong giờ bán (6h–23h) và khi có người đang đăng nhập.
New-Item -Path 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings' -Force | Out-Null
New-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings' -Name ActiveHoursStart -Value 6 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings' -Name ActiveHoursEnd -Value 23 -PropertyType DWord -Force | Out-Null
New-Item -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Force | Out-Null
New-ItemProperty -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Name NoAutoRebootWithLoggedOnUsers `
  -Value 1 -PropertyType DWord -Force | Out-Null
# Giờ máy: bật đồng bộ giờ tự động (giờ sai làm lệch giờ hóa đơn).
Set-Service -Name W32Time -StartupType Automatic -ErrorAction SilentlyContinue
Start-Service -Name W32Time -ErrorAction SilentlyContinue
& w32tm.exe /resync /nowait 2>&1 | Out-Null

# Sao lưu tự động: 2 phút sau khi bật máy + mỗi giờ (ra ổ USB nếu đang cắm).
$hd = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$Goc\sao-luu.ps1`" -DuLieu `"$DuLieu`" -Goc `"$Goc`""
$tgBat = New-ScheduledTaskTrigger -AtStartup
$tgBat.Delay = 'PT2M'
$tgGio = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(5) -RepetitionInterval (New-TimeSpan -Hours 1)
$cd = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$ng = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $TASK_SAO_LUU -Action $hd -Trigger @($tgBat, $tgGio) -Settings $cd -Principal $ng -Force | Out-Null

# Lối tắt trên màn hình (mọi người dùng máy này).
$desk = [Environment]::GetFolderPath('CommonDesktopDirectory')
Set-Content -Path "$desk\Quản lý bán hàng.url" -Encoding ASCII -Value "[InternetShortcut]`r`nURL=http://localhost:$($ch.congQuanLy)/`r`n"
Set-Content -Path "$desk\Bán hàng.url" -Encoding ASCII -Value "[InternetShortcut]`r`nURL=http://localhost:$($ch.congBanHang)/`r`n"

# ---------------------------------------------------------------------------------------------------------------
$ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.PrefixOrigin -in @('Dhcp', 'Manual') -and $_.IPAddress -notlike '169.254.*' } |
  Select-Object -First 1).IPAddress
if ($json -and $json.status -eq 'CREATED') {
  Buoc 'Phiếu bàn giao'
  $phieu = @"
PHIẾU BÀN GIAO — PHẦN MỀM BÁN HÀNG KIOT DVNN
Ngày cài: $(Get-Date -Format 'dd/MM/yyyy HH:mm')     Bản: $phienBan
Cửa hàng / chi nhánh: $($ch.tenChiNhanh)

Trang quản lý (trên máy này):   http://localhost:$($ch.congQuanLy)
Màn hình bán hàng (máy này):    http://localhost:$($ch.congBanHang)
Máy khác trong cửa hàng:        http://$($ip):$($ch.congQuanLy)  (quản lý)   http://$($ip):$($ch.congBanHang)  (bán hàng)

Tài khoản Chủ cửa hàng:   $($json.username)
Mật khẩu ban đầu:         $($json.password)

VIỆC CẦN LÀM NGAY:
 1. Đăng nhập, ĐỔI MẬT KHẨU và bật xác thực 2 lớp (ứng dụng Google Authenticator trên điện thoại).
 2. Cắm 1 ổ USB riêng cho sao lưu: tạo file KIOT-SAO-LUU.txt (để trống) ở thư mục gốc ổ USB.
    Máy tự chép bản sao lưu ra ổ đó mỗi giờ.
 3. Cất phiếu này ở nơi an toàn rồi XÓA file này khỏi máy.

Dữ liệu cửa hàng nằm ở $DuLieu trên máy này — nhà cung cấp phần mềm không giữ bản nào.
"@
  $filePhieu = "$([Environment]::GetFolderPath('Desktop'))\PHIEU-BAN-GIAO-KIOT.txt"
  Set-Content -Path $filePhieu -Value $phieu -Encoding UTF8
  Write-Host $phieu
  Write-Host "(Đã lưu: $filePhieu)" -ForegroundColor Yellow
}

Ghi "Cài xong bản $phienBan"
Write-Host ''
Write-Host "✔ Xong. Trang quản lý: http://localhost:$($ch.congQuanLy)   Máy khác: http://$($ip):$($ch.congQuanLy)" -ForegroundColor Green
if (-not $KhongHoi) { Start-Process "http://localhost:$($ch.congQuanLy)/" }
