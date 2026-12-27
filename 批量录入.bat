@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "models.txt" (
  echo 没有找到 models.txt。
  echo 请把待录入的机体按「每行一台」写进 models.txt，格式可参考 models.example.txt。
  echo 示例：HG 1/144 扎古II F2（吉翁军样式）
  pause
  exit /b 1
)

python auto_import.py models.txt
pause
