@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8

where python >nul 2>nul
if errorlevel 1 (
  echo.
  echo [错误] 未找到 Python，请先安装 Python 3。
  echo.
  pause
  exit /b 1
)

echo ============================================================
echo   模型档案库 · 公网共享
echo   使用系统自带 OpenSSH 建立临时公网链接。
echo   每个人注册自己的账号，收藏数据互相独立。
echo   保持本窗口开启，其他人才能访问。
echo ============================================================
echo.
python -u share_public.py
if errorlevel 1 (
  echo.
  echo 公网共享启动失败，请检查网络连接和 OpenSSH 客户端。
)
pause
