@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
rem 以脚本所在目录定位工程，不写死任何盘符或旧目录名
set "ROOT=%~dp0"
if not "%~1"=="" set "ROOT=%~1"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
if not exist "%ROOT%\settings" (
    echo [错误] 未在脚本所在目录找到 Cocos 工程（缺少 settings 文件夹）。
    echo        请把本更新包解压到工程根目录后再运行。
    pause
    exit /b 1
)
set "LATEST="
for /f "delims=" %%D in ('dir /b /ad /o-n "%ROOT%\_backup_*" 2^>nul') do if not defined LATEST set "LATEST=%%D"
if not defined LATEST (
    echo [错误] 未找到 _backup_* 备份目录，无法回滚。
    pause
    exit /b 1
)
echo ============================================
echo 碎链者 · 回滚到最近一次备份
echo 脚本目录：%~dp0
echo 工程目录：%ROOT%
echo 使用备份：%LATEST%
echo ============================================
set "FILES=Battle.ts GameData.ts GameRoot.ts MatrixGrowth.ts SaveData.ts Shop.ts AudioMgr.ts LeaderboardService.ts"
for %%F in (%FILES%) do (
    if exist "%ROOT%\%LATEST%\assets\scripts\%%F" (
        copy /Y "%ROOT%\%LATEST%\assets\scripts\%%F" "%ROOT%\assets\scripts\%%F" >nul
        echo [还原] assets\scripts\%%F
    ) else (
        echo [跳过] 备份中无 %%F
    )
)
echo.
echo 回滚完成。请回到 Cocos Creator 等待重新导入。
pause
