@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title 家谱本地服务（请保持本窗口开启）

set "ARGS=8765 --open"
if /I "%~1"=="--no-open" set "ARGS=8765"

rem ---------- 1) WorkBuddy 随附的 Python（不依赖系统 PATH）----------
set "PY="
for /d %%D in ("%USERPROFILE%\.workbuddy\binaries\python\versions\3.*") do (
  if not defined PY if exist "%%~fD\python.exe" set "PY=%%~fD\python.exe"
)
if defined PY (
  "%PY%" start.py %ARGS%
  goto :done
)

rem ---------- 2) 系统 Python 启动器 py -3 ----------
where py >nul 2>nul
if not errorlevel 1 (
  py -3 -c "import sys" >nul 2>nul
  if not errorlevel 1 (
    py -3 start.py %ARGS%
    goto :done
  )
)

rem ---------- 3) 系统 PATH 中的 python ----------
where python >nul 2>nul
if not errorlevel 1 (
  python -c "import sys" >nul 2>nul
  if not errorlevel 1 (
    python start.py %ARGS%
    goto :done
  )
)

echo 未找到可用的 Python 3，无法启动家谱本地服务。
echo 请先安装 Python 3，或从 WorkBuddy 内重新运行本应用。
pause
exit /b 1

:done
if errorlevel 1 (
  echo.
  echo 服务未能正常启动或已异常退出，请查看上方提示。
  pause
)
exit /b %errorlevel%
