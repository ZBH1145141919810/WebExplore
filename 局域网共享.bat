@echo off
chcp 65001 >nul
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo.
  echo [错误] 未找到 Python，请先安装 Python 3。
  echo.
  pause
  exit /b 1
)

echo 正在启动局域网共享...
echo 同一 Wi-Fi 下的设备可通过窗口中显示的局域网地址访问。
echo 本窗口需要保持运行。
echo.
python serve.py --lan
pause
