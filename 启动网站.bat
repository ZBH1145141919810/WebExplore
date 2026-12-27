@echo off
chcp 65001 >nul
cd /d "%~dp0"

rem MODEL ARCHIVE local launcher
where python >nul 2>nul
if errorlevel 1 (
  echo.
  echo [错误] 未找到 Python。
  echo 请安装 Python 3，或直接用浏览器打开 index.html。
  echo.
  pause
  exit /b 1
)

echo 正在启动「模型档案库」...
echo 本窗口需要保持运行；关闭窗口后网站即停止。
echo.
python serve.py
if errorlevel 1 (
  echo.
  echo 启动失败。请确认 Python 3 可用，或直接用浏览器打开 index.html。
  pause
)
