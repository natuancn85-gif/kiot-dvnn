@echo off
rem Kiot DVNN - bo cai Windows. Bam dup chuot (tu xin quyen quan tri).
net session >NUL 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath \"%~f0\" -ArgumentList \"%*\" -Verb RunAs"
  exit /b
)
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0cai-dat.ps1" %*
if errorlevel 1 echo. & echo CAI DAT LOI - chup man hinh nay gui ky thuat. Nhat ky: C:\KiotDVNN-DuLieu\nhat-ky\cai-dat.log
if not "%1"=="-KhongHoi" pause
