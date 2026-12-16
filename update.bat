@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
rem 以脚本所在目录定位工程，不写死任何盘符或旧目录名
set "ROOT=%~dp0"
if not "%~1"=="" set "ROOT=%~1"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
if not exist "%ROOT%\settings" (
    echo [错误] 未在脚本所在目录找到 Cocos 工程（缺少 settings 文件夹）。
    echo        请把本更新包解压到工程根目录后再运行，例如：
    echo        工程根目录\update.bat
    echo        也可以把工程根目录作为参数：update.bat "工程根目录"
    pause
    exit /b 1
)
if not exist "%ROOT%\assets\scripts" mkdir "%ROOT%\assets\scripts"
for /f %%I in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set "TS=%%I"
if "%TS%"=="" set "TS=manual"
set "BAK=%ROOT%\_backup_%TS%"
echo ============================================
echo 碎链者 · 圣剑/战意 更新包
echo 脚本目录：%~dp0
echo 工程目录：%ROOT%
echo 备份目录：%BAK%
echo ============================================
if not exist "%BAK%\assets\scripts" mkdir "%BAK%\assets\scripts"
set "FILES=Battle.ts GameData.ts GameRoot.ts MatrixGrowth.ts SaveData.ts Shop.ts AudioMgr.ts LeaderboardService.ts"
set "FAIL="
for %%F in (%FILES%) do (
    if exist "%ROOT%\assets\scripts\%%F" (
        copy /Y "%ROOT%\assets\scripts\%%F" "%BAK%\assets\scripts\%%F" >nul
        echo [备份] assets\scripts\%%F
    )
)
for %%F in (%FILES%) do (
    if /I "%~dp0assets\scripts\%%F"=="%ROOT%\assets\scripts\%%F" (
        echo [就位] assets\scripts\%%F 已在工程目录
    ) else (
        copy /Y "%~dp0assets\scripts\%%F" "%ROOT%\assets\scripts\%%F" >nul
        if errorlevel 1 (
            echo [失败] assets\scripts\%%F
            set "FAIL=1"
        ) else (
            echo [覆盖] assets\scripts\%%F
        )
    )
)
echo.
if defined FAIL (
    echo 有文件覆盖失败，请检查文件占用或权限后重试。
    pause
    exit /b 2
)
echo 更新完成：共 8 个脚本。请回到 Cocos Creator 等待重新导入后预览。
echo 回滚：在工程根目录运行 rollback.bat
pause
