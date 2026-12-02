@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================
echo  Citrus Image Compression - 安装依赖
echo ========================================
echo.

where npm >nul 2>&1
if errorlevel 1 (
  echo [错误] 未找到 npm，请先安装 Node.js:
  echo   https://nodejs.org/
  echo.
  echo 安装 Node.js 后重新运行本脚本。
  pause
  exit /b 1
)

echo 正在安装 sharp ...
call npm install
if errorlevel 1 (
  echo.
  echo [错误] npm install 失败
  pause
  exit /b 1
)

echo.
echo 正在保存 Node.js 路径 ...
for /f "delims=" %%i in ('where node 2^>nul') do (
  echo {"nodePath":"%%i"}> node-path.json
  echo 已保存: %%i
  goto :saved
)
:saved

echo.
echo 安装完成。请重启 Cocos Creator 后打开「扩展 - 图片压缩工具」。
pause
