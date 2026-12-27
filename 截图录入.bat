@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "订单截图" (
  mkdir "订单截图"
  echo 已创建「订单截图」文件夹。
  echo 请把淘宝 / 拼多多 / 京东 / 闲鱼的订单截图放进去，然后再次双击本文件。
  pause
  exit /b 1
)

python ocr_import.py "订单截图"
pause
