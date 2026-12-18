@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
set "ROOT=%~dp0"
if not "%~1"=="" set "ROOT=%~1"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
if not exist "%ROOT%\settings" (
    echo [错误] 未找到 Cocos 工程（缺少 settings 文件夹）。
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
echo 工程目录：%ROOT%
echo 使用备份：%LATEST%
echo ============================================
set "FILES=assets\scripts\AccountGrowth.ts assets\scripts\Achievements.ts assets\scripts\Battle.ts assets\scripts\GameData.ts assets\scripts\GameRoot.ts assets\scripts\IdleGrowth.ts assets\scripts\MatrixGrowth.ts assets\scripts\PetCombat.ts assets\scripts\SaveData.ts assets\scripts\Shop.ts assets\scripts\UIKit.ts tests\weapon-skills.test.ts"
for %%F in (%FILES%) do (
    if exist "%ROOT%\%LATEST%\%%F" (
        copy /Y "%ROOT%\%LATEST%\%%F" "%ROOT%\%%F" >nul
        echo [还原] %%F
    ) else (
        echo [跳过] 备份中无 %%F
    )
)
if exist "%ROOT%\%LATEST%\assets\art\tex\ui\icons" (
    copy /Y "%ROOT%\%LATEST%\assets\art\tex\ui\icons\*.png" "%ROOT%\assets\art\tex\ui\icons\" >nul
    echo [还原] assets\art\tex\ui\icons
)
echo.
echo 说明：assets\art\tex\skills\v2 与 assets\art\tex\ui\components 为新增目录，回滚不会删除；
echo      如需彻底还原，请手动删除这两个目录（Cocos 会一并清理对应 .meta）。
echo 回滚完成。请回到 Cocos Creator 等待重新导入。
pause
