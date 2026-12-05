# TM3 — Kết nối từ xa bằng Cloudflare Tunnel trong TÀI KHOẢN + TÊN MIỀN CỦA KHÁCH (nhà cung cấp phần mềm không giữ gì).
# Sau khi chạy: https://quanly.<tên miền> (trang quản lý), https://banhang.<tên miền> (bán hàng) — vào được từ mọi nơi, không cần IP tĩnh,
# không mở cổng modem. Máy chủ tắt / mất mạng → khi có lại, đường hầm tự nối lại (dịch vụ KiotDVNN-DuongHam).
#
# Cách 1 (tự động — khuyên dùng): tạo API Token trong tài khoản Cloudflare của khách với 3 quyền:
#     Account · Cloudflare Tunnel · Edit     Zone · DNS · Edit     Zone · Zone · Read   (chỉ chọn đúng tên miền của khách)
#   powershell -ExecutionPolicy Bypass -File C:\KiotDVNN\ket-noi-tu-xa.ps1 -TenMien cuahang.vn -ApiToken <token>
#   Mã API chỉ dùng trong lúc chạy, KHÔNG lưu lại — dùng xong nên xóa token đó trên Cloudflare.
#
# Cách 2 (tay): tự tạo đường hầm trên trang Cloudflare (Zero Trust → Networks → Tunnels), thêm 2 "Public hostname":
#     quanly.<tên miền> → HTTP 127.0.0.1:8180      banhang.<tên miền> → HTTP 127.0.0.1:8181
#   rồi chép mã cài (token) của đường hầm:
#   powershell -ExecutionPolicy Bypass -File C:\KiotDVNN\ket-noi-tu-xa.ps1 -TenMien cuahang.vn -TunnelToken <mã>
#
# Ngắt kết nối từ xa: ... ket-noi-tu-xa.ps1 -Ngat
param(
  [string]$TenMien = '',
  [string]$ApiToken = '',
  [string]$TunnelToken = '',
  [string]$TenQuanLy = 'quanly',
  [string]$TenBanHang = 'banhang',
  [switch]$Ngat,
  [string]$Goc = 'C:\KiotDVNN',
  [string]$DuLieu = 'C:\KiotDVNN-DuLieu'
)
. "$PSScriptRoot\chung.ps1"

$laQuanTri = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $laQuanTri) { Loi 'Cần chạy bằng quyền quản trị.' }
if (-not (Test-Path "$DuLieu\cau-hinh.json")) { Loi 'Máy này chưa cài phần mềm (chạy CaiDat.cmd trước).' }
$ch = DocCauHinh

if ($Ngat) {
  Buoc 'Ngắt kết nối từ xa'
  DungDichVu $DV_DUONG_HAM
  if (CoDichVu $DV_DUONG_HAM) { Chay "$DuLieu\dich-vu\$DV_DUONG_HAM.exe" @('uninstall') | Out-Null }
  foreach ($k in 'tunnelToken', 'tenMien', 'hostQuanLy', 'hostBanHang') { DatCauHinh $ch $k $null }
  GhiCauHinh $ch
  CaiDichVuMayChu $ch
  Restart-Service $DV_APP -Force   # -Force dừng cả dịch vụ phụ thuộc (cổng vào) → bật lại
  Start-Service $DV_CONG
  Write-Host '✔ Đã ngắt. Máy trong cửa hàng vẫn dùng bình thường. (Đường hầm + bản ghi tên miền trên Cloudflare vẫn còn — xóa trên trang Cloudflare nếu không dùng nữa.)' -ForegroundColor Green
  exit 0
}

$TenMien = $TenMien.Trim().ToLower() -replace '^https?://', '' -replace '/.*$', ''
if ($TenMien -notmatch '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$') { Loi "Tên miền không hợp lệ: '$TenMien' (vd. cuahang.vn)" }
if (-not $ApiToken -and -not $TunnelToken) { Loi 'Cần -ApiToken (tự động) hoặc -TunnelToken (đã tạo đường hầm trên trang Cloudflare).' }
$hostQL = "$TenQuanLy.$TenMien"
$hostBH = "$TenBanHang.$TenMien"

if ($ApiToken) {
  Buoc 'Tạo đường hầm trong tài khoản Cloudflare của cửa hàng'
  $api = 'https://api.cloudflare.com/client/v4'
  $hd = @{ Authorization = "Bearer $ApiToken" }
  function CF([string]$method, [string]$path, $body = $null) {
    $p = @{ Method = $method; Uri = "$api$path"; Headers = $hd; ContentType = 'application/json'; TimeoutSec = 30 }
    if ($null -ne $body) { $p.Body = ($body | ConvertTo-Json -Depth 10 -Compress) }
    try { $r = Invoke-RestMethod @p } catch {
      $chiTiet = $_.ErrorDetails.Message
      Loi "Cloudflare từ chối ($method $path): $(if ($chiTiet) { $chiTiet } else { $_.Exception.Message })"
    }
    if (-not $r.success) { Loi "Cloudflare báo lỗi ($method $path): $($r.errors | ConvertTo-Json -Compress)" }
    return $r.result
  }

  $zone = @(CF GET "/zones?name=$TenMien") | Select-Object -First 1
  if (-not $zone) { Loi "Tên miền $TenMien chưa thêm vào tài khoản Cloudflare này (hoặc token không có quyền Zone · Read cho tên miền đó)." }
  if ($zone.status -ne 'active') {
    Write-Host "⚠ Tên miền $TenMien trên Cloudflare đang '$($zone.status)' — cần đổi nameserver ở nơi mua tên miền sang: $($zone.name_servers -join ', ')" -ForegroundColor Yellow
  }
  $acc = $zone.account.id
  $tenDH = ('kiot-' + $env:COMPUTERNAME.ToLower()) -replace '[^a-z0-9-]', '-'
  $dh = @(CF GET "/accounts/$acc/cfd_tunnel?name=$tenDH&is_deleted=false") | Select-Object -First 1
  if (-not $dh) { $dh = CF POST "/accounts/$acc/cfd_tunnel" @{ name = $tenDH; config_src = 'cloudflare' } }
  Ghi "Đường hầm $tenDH ($($dh.id))"

  CF PUT "/accounts/$acc/cfd_tunnel/$($dh.id)/configurations" @{
    config = @{
      ingress = @(
        @{ hostname = $hostQL; service = 'http://127.0.0.1:8180'; originRequest = @{} },
        @{ hostname = $hostBH; service = 'http://127.0.0.1:8181'; originRequest = @{} },
        @{ service = 'http_status:404' }
      )
    }
  } | Out-Null

  foreach ($h in @($hostQL, $hostBH)) {
    $bg = @{ type = 'CNAME'; name = $h; content = "$($dh.id).cfargotunnel.com"; proxied = $true; comment = 'Kiot DVNN' }
    $cu = @(CF GET "/zones/$($zone.id)/dns_records?name=$h") | Select-Object -First 1
    if ($cu) {
      if ($cu.type -ne 'CNAME') { Loi "Tên $h đã có bản ghi $($cu.type) khác trên Cloudflare — xóa bản ghi đó hoặc chọn -TenQuanLy / -TenBanHang khác." }
      CF PUT "/zones/$($zone.id)/dns_records/$($cu.id)" $bg | Out-Null
    } else { CF POST "/zones/$($zone.id)/dns_records" $bg | Out-Null }
  }
  $TunnelToken = CF GET "/accounts/$acc/cfd_tunnel/$($dh.id)/token"
  if (-not $TunnelToken) { Loi 'Không lấy được mã đường hầm.' }
}

Buoc 'Cài dịch vụ kết nối từ xa'
DatCauHinh $ch 'tunnelToken' "$TunnelToken"
DatCauHinh $ch 'tenMien' $TenMien
DatCauHinh $ch 'hostQuanLy' $hostQL
DatCauHinh $ch 'hostBanHang' $hostBH
GhiCauHinh $ch
DungDichVu $DV_DUONG_HAM
CaiDichVuDuongHam $ch
CaiDichVuMayChu $ch   # để máy chủ app biết tên miền → nhắc gia hạn
KhoaThuMuc "$DuLieu\dich-vu"
Restart-Service $DV_APP -Force   # -Force dừng cả dịch vụ phụ thuộc (cổng vào) → bật lại
Start-Service $DV_CONG
BatDuongHam

Buoc 'Chờ đường hầm nối'
$log = "$DuLieu\nhat-ky\$DV_DUONG_HAM.err.log"
$noi = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Seconds 1
  $t = (Get-Content $log -Raw -ErrorAction SilentlyContinue)
  if ($t -match 'Registered tunnel connection') { $noi = $true; break }
}
if ($noi) {
  Write-Host '✔ Đường hầm đã nối với Cloudflare.' -ForegroundColor Green
} else {
  Write-Host "⚠ Chưa thấy đường hầm nối (mã đường hầm sai, hoặc mạng chặn Cloudflare). Xem $log" -ForegroundColor Yellow
}
$ok = ChoHealth "https://$hostQL/health" 30
Write-Host ''
Write-Host "Trang quản lý:  https://$hostQL" -ForegroundColor Green
Write-Host "Bán hàng:       https://$hostBH" -ForegroundColor Green
if (-not $ok) { Write-Host '(Tên miền mới có thể mất vài phút đến vài giờ mới vào được — thử lại sau.)' -ForegroundColor Yellow }
Write-Host 'Nhớ: bật xác thực 2 lớp cho tài khoản Cloudflare và tài khoản Chủ cửa hàng; bật tự gia hạn tên miền.'
