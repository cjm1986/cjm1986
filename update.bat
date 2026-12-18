@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
rem 以脚本所在目录定位工程，不写死盘符
set "ROOT=%~dp0"
if not "%~1"=="" set "ROOT=%~1"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
if not exist "%ROOT%\settings" (
    echo [错误] 未找到 Cocos 工程（缺少 settings 文件夹）。
    echo        请把本包解压到工程根目录后再运行，或：update.bat "工程根目录"
    pause
    exit /b 1
)
for /f %%I in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set "TS=%%I"
if "%TS%"=="" set "TS=manual"
set "BAK=%ROOT%\_backup_%TS%"
echo ============================================
echo 碎链者 · 更新包（逻辑修复 + 卡牌 + 界面 + 图标）
echo 工程目录：%ROOT%
echo 备份目录：%BAK%
echo ============================================

set "FILES=assets\scripts\AccountGrowth.ts assets\scripts\Achievements.ts assets\scripts\Battle.ts assets\scripts\GameData.ts assets\scripts\GameRoot.ts assets\scripts\IdleGrowth.ts assets\scripts\MatrixGrowth.ts assets\scripts\PetCombat.ts assets\scripts\SaveData.ts assets\scripts\Shop.ts assets\scripts\UIKit.ts tests\weapon-skills.test.ts"

rem 1) 备份将被覆盖的脚本与 UI 图标
set "FAIL="
for %%F in (%FILES%) do (
    if exist "%ROOT%\%%F" (
        if not exist "%BAK%\%%~pF" mkdir "%BAK%\%%~pF" >nul 2>nul
        copy /Y "%ROOT%\%%F" "%BAK%\%%F" >nul
    )
)
if exist "%ROOT%\assets\art\tex\ui\icons" (
    if not exist "%BAK%\assets\art\tex\ui\icons" mkdir "%BAK%\assets\art\tex\ui\icons" >nul 2>nul
    copy /Y "%ROOT%\assets\art\tex\ui\icons\*.png" "%BAK%\assets\art\tex\ui\icons\" >nul
)

rem 2) 覆盖脚本与测试
for %%F in (%FILES%) do (
    if not exist "%ROOT%\%%~pF" mkdir "%ROOT%\%%~pF" >nul 2>nul
    copy /Y "%~dp0%%F" "%ROOT%\%%F" >nul
    if errorlevel 1 ( echo [失败] %%F & set "FAIL=1" ) else ( echo [覆盖] %%F )
)

rem 3) 图标：技能 v2 / UI 图标 / 九宫格组件（只复制文件，不建 .meta）
for %%D in (assets\art\tex\skills\v2 assets\art\tex\ui\icons assets\art\tex\ui\components) do (
    if not exist "%ROOT%\%%D" mkdir "%ROOT%\%%D" >nul 2>nul
    xcopy /Y /Q "%~dp0%%D\*.png" "%ROOT%\%%D\" >nul
    if errorlevel 1 ( echo [失败] %%D & set "FAIL=1" ) else ( echo [图标] %%D )
)

echo.
if defined FAIL (
    echo 有文件复制失败，请检查占用或权限后重试；备份在 %BAK%
    pause
    exit /b 2
)
echo 更新完成：11 个脚本 + 1 个测试 + 86 张图标（50 技能 / 16 UI / 20 组件）。
echo 打开 Cocos Creator 后等待自动导入；若图标未刷新，对三个图标目录右键 Reimport Asset。
echo 回滚：在工程根目录运行 rollback.bat
pause
