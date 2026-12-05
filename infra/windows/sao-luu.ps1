# TM2 — Sao lưu CSDL bản Windows. Bộ cài đặt lịch: 2 phút sau khi bật máy + mỗi giờ (tác vụ KiotDVNN-SaoLuu, tài khoản SYSTEM).
#  - Bản sao lưu ở <dữ liệu>\sao-luu: giữ mọi bản trong 48 giờ gần nhất + 1 bản / ngày trong 30 ngày.
#  - Ổ USB / ổ ngoài có file KIOT-SAO-LUU.txt ở thư mục gốc: chép bản mới nhất + ảnh hàng sang \KiotDVNN-SaoLuu (giữ 60 bản).
#  - Mỗi bản được kiểm đọc lại được (pg_restore --list) trước khi giữ.
param(
  [string]$Goc = 'C:\KiotDVNN',
  [string]$DuLieu = 'C:\KiotDVNN-DuLieu'
)
$ErrorActionPreference = 'Stop'
$CONG_CSDL = 5433
$thuMuc = "$DuLieu\sao-luu"
$nhatKy = "$DuLieu\nhat-ky\sao-luu.log"
function Ghi($s) { Add-Content -Path $nhatKy -Value "$(Get-Date -Format s) $s" -Encoding UTF8 }

try {
  New-Item -ItemType Directory -Force -Path $thuMuc | Out-Null
  $ch = Get-Content "$DuLieu\cau-hinh.json" -Raw -Encoding UTF8 | ConvertFrom-Json
  $pgBin = "$Goc\runtime\pgsql\bin"
  $ten = "kiot-$(Get-Date -Format 'yyyyMMdd-HHmm').dump"
  $tam = "$thuMuc\$ten.tam"
  $env:PGPASSWORD = $ch.matKhauCsdl
  $cu = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $o = & "$pgBin\pg_dump.exe" -h 127.0.0.1 -p $CONG_CSDL -U postgres -d kiot -Fc -Z 6 -f $tam 2>&1 | ForEach-Object { "$_" }
    if ($LASTEXITCODE -ne 0) { throw "pg_dump lỗi: $($o -join ' ')" }
    $ds = & "$pgBin\pg_restore.exe" --list $tam 2>&1 | ForEach-Object { "$_" }
    if ($LASTEXITCODE -ne 0 -or -not ($ds -match 'TABLE DATA')) { throw 'Bản sao lưu vừa tạo không đọc lại được' }
  } finally { $ErrorActionPreference = $cu; Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
  Move-Item $tam "$thuMuc\$ten" -Force
  $kb = [math]::Round((Get-Item "$thuMuc\$ten").Length / 1KB)
  Ghi "OK $ten ($kb KB)"

  # Giữ: mọi bản trong 48 giờ; cũ hơn → bản mới nhất mỗi ngày trong 30 ngày; còn lại xóa.
  $bay = Get-Date
  $daGiuNgay = @{}
  Get-ChildItem $thuMuc -Filter 'kiot-*.dump' | Sort-Object Name -Descending | ForEach-Object {
    $tuoi = $bay - $_.LastWriteTime
    if ($tuoi.TotalHours -le 48) { return }
    $ngay = $_.LastWriteTime.ToString('yyyyMMdd')
    if ($tuoi.TotalDays -le 30 -and -not $daGiuNgay.ContainsKey($ngay)) { $daGiuNgay[$ngay] = 1; return }
    Remove-Item $_.FullName -Force
  }
  Get-ChildItem $thuMuc -Filter '*.tam' | Where-Object { ($bay - $_.LastWriteTime).TotalHours -gt 2 } | Remove-Item -Force

  # Ổ ngoài đánh dấu KIOT-SAO-LUU.txt
  $oNgoai = Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Root -and (Test-Path (Join-Path $_.Root 'KIOT-SAO-LUU.txt')) }
  foreach ($o in $oNgoai) {
    try {
      $dich = Join-Path $o.Root 'KiotDVNN-SaoLuu'
      New-Item -ItemType Directory -Force -Path $dich | Out-Null
      Copy-Item "$thuMuc\$ten" "$dich\$ten" -Force
      Copy-Item "$DuLieu\cau-hinh.json" "$dich\cau-hinh.json" -Force
      & "$env:SystemRoot\System32\robocopy.exe" "$DuLieu\anh" "$dich\anh" /E /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
      Get-ChildItem $dich -Filter 'kiot-*.dump' | Sort-Object Name -Descending | Select-Object -Skip 60 | Remove-Item -Force
      Ghi "Đã chép sang $dich"
    } catch { Ghi "LỖI chép sang ổ $($o.Root): $($_.Exception.Message)" }
  }
  Set-Content -Path "$thuMuc\lan-cuoi.txt" -Value "$(Get-Date -Format s) $ten" -Encoding UTF8
} catch {
  Ghi "LỖI $($_.Exception.Message)"
  exit 1
}
