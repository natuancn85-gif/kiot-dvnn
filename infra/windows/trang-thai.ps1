# TM3 — Xem nhanh tình trạng máy chủ cửa hàng (để kỹ thuật hỗ trợ qua điện thoại / UltraViewer / TeamViewer).
#   powershell -ExecutionPolicy Bypass -File C:\KiotDVNN\trang-thai.ps1
param(
  [string]$Goc = 'C:\KiotDVNN',
  [string]$DuLieu = 'C:\KiotDVNN-DuLieu'
)
. "$PSScriptRoot\chung.ps1"
$ErrorActionPreference = 'Continue'
$loi = 0
function Dong([string]$ten, [bool]$tot, [string]$ghiChu) {
  $dau = if ($tot) { '✔' } else { '✖' }
  $mau = if ($tot) { 'Green' } else { 'Red' }
  if (-not $tot) { $script:loi++ }
  Write-Host ("{0} {1,-28} {2}" -f $dau, $ten, $ghiChu) -ForegroundColor $mau
}

$phienBan = (Get-Content "$Goc\PHIEN-BAN.txt" -ErrorAction SilentlyContinue | Select-Object -First 1)
Write-Host "Kiot DVNN — tình trạng máy chủ (bản $phienBan) — $(Get-Date -Format 'dd/MM/yyyy HH:mm')"
Write-Host ''
$ch = $null
if (Test-Path "$DuLieu\cau-hinh.json") { $ch = DocCauHinh }

foreach ($dv in @($DV_CSDL, $DV_APP, $DV_CONG)) {
  $s = Get-Service $dv -ErrorAction SilentlyContinue
  Dong $dv ($s -and $s.Status -eq 'Running') $(if ($s) { "$($s.Status)" } else { 'chưa cài' })
}
$qlCong = if ($ch) { $ch.congQuanLy } else { 8080 }
$tot = $false
try { $tot = (Invoke-WebRequest "http://127.0.0.1:$qlCong/health" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200 } catch { }
Dong 'Phần mềm trả lời' $tot "http://127.0.0.1:$qlCong/health"

# Đường hầm + tên miền
$tunnel = if ($ch) { LayCauHinh $ch 'tunnelToken' } else { $null }
if ($tunnel) {
  $s = Get-Service $DV_DUONG_HAM -ErrorAction SilentlyContinue
  Dong 'Kết nối từ xa (dịch vụ)' ($s -and $s.Status -eq 'Running') $(if ($s) { "$($s.Status)" } else { 'chưa cài' })
  $h = LayCauHinh $ch 'hostQuanLy'
  $tot = $false
  try { $tot = (Invoke-WebRequest "https://$h/health" -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200 } catch { }
  Dong 'Vào từ xa' $tot "https://$h"
  $tm = LayCauHinh $ch 'tenMien'
  try {
    $r = Invoke-RestMethod "https://rdap.org/domain/$tm" -TimeoutSec 15
    $het = ($r.events | Where-Object { $_.eventAction -eq 'expiration' } | Select-Object -First 1).eventDate
    if ($het) {
      $con = [int]([datetime]$het - (Get-Date)).TotalDays
      Dong "Hạn tên miền $tm" ($con -gt 30) "còn $con ngày ($(([datetime]$het).ToString('dd/MM/yyyy')))"
    } else { Write-Host "  Hạn tên miền $tm`: không đọc được — tự kiểm ở nơi mua tên miền" }
  } catch { Write-Host "  Hạn tên miền $tm`: không đọc được — tự kiểm ở nơi mua tên miền" }
} else {
  Write-Host '  Kết nối từ xa: chưa bật (ket-noi-tu-xa.ps1)'
}

# Sao lưu
$cuoi = Get-ChildItem "$DuLieu\sao-luu" -Filter 'kiot-*.dump' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($cuoi) {
  $gio = [int]((Get-Date) - $cuoi.LastWriteTime).TotalHours
  Dong 'Sao lưu gần nhất' ($gio -le 2) "$($cuoi.Name) ($gio giờ trước)"
} else { Dong 'Sao lưu gần nhất' $false 'chưa có bản nào' }
$usb = Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Root -and (Test-Path (Join-Path $_.Root 'KIOT-SAO-LUU.txt')) }
if ($usb) { Write-Host "✔ Ổ USB sao lưu                $($usb.Root -join ', ')" -ForegroundColor Green }
else { Write-Host '⚠ Ổ USB sao lưu                không cắm (cắm USB có file KIOT-SAO-LUU.txt)' -ForegroundColor Yellow }

# Máy
$o = Get-PSDrive -Name ($DuLieu.Substring(0, 1))
Dong "Ổ $($o.Name): còn trống" ($o.Free -gt 5GB) "$([math]::Round($o.Free / 1GB, 1)) GB"
$ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.PrefixOrigin -in @('Dhcp', 'Manual') -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1).IPAddress
Write-Host "  Máy khác trong cửa hàng vào: http://$($ip):$qlCong"
$bat = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime
Write-Host "  Bật máy lúc: $($bat.ToString('dd/MM/yyyy HH:mm'))"
Write-Host ''
if ($loi) { Write-Host "Có $loi mục cần xem (✖)." -ForegroundColor Red; exit 1 } else { Write-Host 'Mọi thứ bình thường.' -ForegroundColor Green }
