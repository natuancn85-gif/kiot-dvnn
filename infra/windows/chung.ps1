# TM2/TM3 — Hàm dùng chung cho bộ cài / kết nối từ xa / tình trạng. Nạp bằng: . "$PSScriptRoot\chung.ps1"
# Cần có sẵn $Goc và $DuLieu trước khi nạp.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
# Windows PowerShell 5.1 mặc định chưa bật TLS 1.2 (cần cho api.cloudflare.com, rdap.org).
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$DV_DUONG_HAM = 'KiotDVNN-DuongHam'
$CONG_CSDL = 5433
$CONG_APP = 3000
$DV_CSDL = 'KiotDVNN-CSDL'
$DV_APP = 'KiotDVNN-MayChu'
$DV_CONG = 'KiotDVNN-CongVao'
$TASK_SAO_LUU = 'KiotDVNN-SaoLuu'

function Buoc($s) { Write-Host ''; Write-Host "▸ $s" -ForegroundColor Cyan; Ghi "== $s" }
function Ghi($s) {
  if (Test-Path "$DuLieu\nhat-ky") { Add-Content -Path "$DuLieu\nhat-ky\cai-dat.log" -Value "$(Get-Date -Format s) $s" -Encoding UTF8 }
}
function Loi($s) { Write-Host ''; Write-Host "✖ $s" -ForegroundColor Red; Ghi "LỖI $s"; throw $s }
function Chay([string]$exe, [string[]]$thamSo) {
  Ghi "$exe $($thamSo -join ' ')"
  # Windows PowerShell 5.1: chương trình ghi ra stderr + 2>&1 + ErrorAction Stop = lỗi giả → tạm để Continue.
  $cu = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = @(& $exe @thamSo 2>&1 | ForEach-Object { "$_" }) } finally { $ErrorActionPreference = $cu }
  $ma = $LASTEXITCODE
  $out | ForEach-Object { Ghi "  $_" }
  if ($ma -ne 0) { Loi "Lệnh $([IO.Path]::GetFileName($exe)) lỗi (mã $ma): $($out | Select-Object -Last 5 | Out-String)" }
  return $out
}
function NgauNhien([int]$soByte = 32) {
  $b = New-Object byte[] $soByte
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  return (($b | ForEach-Object { $_.ToString('x2') }) -join '')
}
function NgauNhienBase64([int]$soByte = 32) {
  $b = New-Object byte[] $soByte
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  return [Convert]::ToBase64String($b)
}
function XmlEsc([string]$s) { return [Security.SecurityElement]::Escape($s) }
function CoDichVu($ten) { return [bool](Get-Service -Name $ten -ErrorAction SilentlyContinue) }
function DungDichVu($ten) {
  if (CoDichVu $ten) {
    $s = Get-Service -Name $ten
    if ($s.Status -ne 'Stopped') { Stop-Service -Name $ten -Force -ErrorAction SilentlyContinue; $s.WaitForStatus('Stopped', '00:01:00') }
  }
}
function CongDangDung([int]$cong) {
  return [bool](Get-NetTCPConnection -LocalPort $cong -State Listen -ErrorAction SilentlyContinue)
}
function ChoCong([int]$cong, [int]$giay) {
  for ($i = 0; $i -lt $giay; $i++) { if (CongDangDung $cong) { return $true }; Start-Sleep -Seconds 1 }
  return $false
}
# Chỉ quản trị + SYSTEM đọc được (file chứa mật khẩu / khóa bí mật).
function KhoaThuMuc($p) {
  Chay "$env:SystemRoot\System32\icacls.exe" @($p, '/inheritance:r', '/grant:r', '*S-1-5-32-544:(OI)(CI)F', '*S-1-5-18:(OI)(CI)F') | Out-Null
}

function CaiWinSW([string]$id, [string]$ten, [string]$moTa, [string]$exe, [string]$thamSo, [hashtable]$bien, [string[]]$phuThuoc) {
  $envXml = ($bien.GetEnumerator() | Sort-Object Name | ForEach-Object { "  <env name=`"$($_.Name)`" value=`"$(XmlEsc $_.Value)`"/>" }) -join "`r`n"
  $depXml = ($phuThuoc | ForEach-Object { "  <depend>$_</depend>" }) -join "`r`n"
  $xml = @"
<service>
  <id>$id</id>
  <name>$(XmlEsc $ten)</name>
  <description>$(XmlEsc $moTa)</description>
  <executable>$(XmlEsc $exe)</executable>
  <arguments>$(XmlEsc $thamSo)</arguments>
  <workingdirectory>$(XmlEsc $Goc)</workingdirectory>
$envXml
$depXml
  <startmode>Automatic</startmode>
  <onfailure action="restart" delay="5 sec"/>
  <onfailure action="restart" delay="10 sec"/>
  <onfailure action="restart" delay="30 sec"/>
  <resetfailure>1 hour</resetfailure>
  <stoptimeout>30 sec</stoptimeout>
  <logpath>$(XmlEsc $nhatKy)</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>8</keepFiles>
  </log>
</service>
"@
  $dv = "$DuLieu\dich-vu"
  $nhatKy = "$DuLieu\nhat-ky"
  Set-Content -Path "$dv\$id.xml" -Value $xml -Encoding UTF8
  # Dịch vụ đang chạy thì file .exe bị khóa → giữ bản cũ (cấu hình .xml mới có hiệu lực khi dịch vụ chạy lại).
  $s = Get-Service $id -ErrorAction SilentlyContinue
  if (-not (Test-Path "$dv\$id.exe") -or -not $s -or $s.Status -eq 'Stopped') {
    Copy-Item "$Goc\runtime\winsw\WinSW-x64.exe" "$dv\$id.exe" -Force
  }
  if (-not (CoDichVu $id)) { Chay "$dv\$id.exe" @('install') | Out-Null }
  # Dịch vụ tự chạy lại nếu chương trình thoát bất thường (thêm cho chắc — ngoài onfailure của WinSW).
  & "$env:SystemRoot\System32\sc.exe" failure $id reset= 3600 actions= restart/5000/restart/10000/restart/30000 | Out-Null
}

function ChoHealth([string]$url, [int]$giay) {
  for ($i = 0; $i -lt $giay; $i++) {
    try { if ((Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { return $true } } catch { }
    Start-Sleep -Seconds 1
  }
  return $false
}

function DocCauHinh() { return (Get-Content "$DuLieu\cau-hinh.json" -Raw -Encoding UTF8 | ConvertFrom-Json) }
function GhiCauHinh($ch) { $ch | ConvertTo-Json | Set-Content -Path "$DuLieu\cau-hinh.json" -Encoding UTF8 }
function DatCauHinh($ch, [string]$ten, $giaTri) {
  if ($ch.PSObject.Properties[$ten]) { $ch.$ten = $giaTri } else { $ch | Add-Member -NotePropertyName $ten -NotePropertyValue $giaTri }
}
function LayCauHinh($ch, [string]$ten) { if ($ch.PSObject.Properties[$ten]) { return $ch.$ten } else { return $null } }

# Dịch vụ máy chủ app (biến môi trường mới cho API → thêm ở đây — CLAUDE.md TM2).
function CaiDichVuMayChu($ch) {
  $node = "$Goc\runtime\node\node.exe"
  CaiWinSW $DV_APP 'Kiot DVNN - May chu app' 'May chu app ban hang Kiot DVNN' $node 'app\api.mjs' @{
    NODE_ENV           = 'production'
    TZ                 = 'Asia/Ho_Chi_Minh'
    PORT               = "$CONG_APP"
    DATABASE_URL       = "postgres://kiot_app:$($ch.matKhauApp)@127.0.0.1:$CONG_CSDL/kiot"
    JWT_SECRET         = $ch.jwtSecret
    SECRET_BOX_KEY     = $ch.secretBoxKey
    OWNER_2FA_REQUIRED = '1'
    DB_POOL_MAX        = '15'
    API_DOCS           = '0'
    TRUST_PROXY        = 'loopback'
    ANH_DIR            = "$DuLieu\anh"
    # 1 máy chủ duy nhất → chạy luôn việc nền; không Redis (sự kiện gửi thẳng — DirectOutboxSink).
    OUTBOX_WORKER      = '1'
    RECALC_WORKER      = '1'
    NIGHTLY_CHECK      = '1'
    CLOCK_CHECK        = '1'
    # TM3: tên miền vào từ xa — nhắc Chủ cửa hàng gia hạn trước 30 ngày.
    KIOT_TEN_MIEN      = "$(LayCauHinh $ch 'tenMien')"
  } @($DV_CSDL)
}

function CaiDichVuCongVao($ch) {
  CaiWinSW $DV_CONG 'Kiot DVNN - Cong vao' 'Cong vao trang quan ly / man hinh ban hang Kiot DVNN' `
    "$Goc\runtime\caddy\caddy.exe" "run --config `"$Goc\Caddyfile`" --adapter caddyfile" @{
    KIOT_GOC      = $Goc.Replace('\', '/')
    KIOT_DULIEU   = $DuLieu.Replace('\', '/')
    CONG_QUAN_LY  = "$($ch.congQuanLy)"
    CONG_BAN_HANG = "$($ch.congBanHang)"
  } @($DV_APP)
}

# TM3: đường hầm Cloudflare (tài khoản + tên miền của khách). Mã đường hầm truyền qua biến môi trường, không nằm trên dòng lệnh.
function CaiDichVuDuongHam($ch) {
  CaiWinSW $DV_DUONG_HAM 'Kiot DVNN - Ket noi tu xa' 'Duong ham Cloudflare cua cua hang (vao phan mem tu xa)' `
    "$Goc\runtime\cloudflared\cloudflared.exe" 'tunnel --no-autoupdate --loglevel info run' @{
    TUNNEL_TOKEN = $ch.tunnelToken
  } @($DV_CONG)
}

# Kết nối từ xa hỏng (mã sai, mạng chặn) KHÔNG được làm hỏng việc cài / máy trong cửa hàng → chỉ cảnh báo.
function BatDuongHam() {
  try { Start-Service $DV_DUONG_HAM -ErrorAction Stop }
  catch { Write-Host "⚠ Chưa bật được kết nối từ xa: $($_.Exception.Message)" -ForegroundColor Yellow; Ghi "Đường hầm: $($_.Exception.Message)" }
}

# Chạy lại máy chủ app (sau khi đổi cấu hình): dừng theo thứ tự phụ thuộc rồi bật lại từng cái — không dùng Restart-Service -Force
# (nó tự bật lại dịch vụ phụ thuộc trước khi máy chủ app sẵn sàng → lỗi "cannot be started").
function ChayLaiMayChu($ch) {
  DungDichVu $DV_DUONG_HAM
  DungDichVu $DV_CONG
  DungDichVu $DV_APP
  Start-Service $DV_APP
  if (-not (ChoHealth "http://127.0.0.1:$CONG_APP/health" 90)) { Loi "Máy chủ app chưa chạy. Xem nhật ký $DuLieu\nhat-ky\$DV_APP.err.log" }
  Start-Service $DV_CONG
  if (-not (ChoHealth "http://127.0.0.1:$($ch.congQuanLy)/health" 30)) { Loi "Cổng vào chưa chạy. Xem nhật ký $DuLieu\nhat-ky\caddy.log" }
  if ((LayCauHinh $ch 'tunnelToken') -and (CoDichVu $DV_DUONG_HAM)) { BatDuongHam }
}
