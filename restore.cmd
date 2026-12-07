@echo off
chcp 65001 >nul
title 哔哩哔哩音量补丁 - 恢复原版
setlocal

rem 如果客户端不在这些位置，把安装目录拖到这个 cmd 上再运行即可
set "APP=%~1"
if "%APP%"=="" if exist "D:\安装\B站\bilibili\哔哩哔哩.exe" set "APP=D:\安装\B站\bilibili"
if "%APP%"=="" if exist "C:\Program Files\bilibili\哔哩哔哩.exe" set "APP=C:\Program Files\bilibili"
if "%APP%"=="" if exist "C:\Program Files (x86)\bilibili\哔哩哔哩.exe" set "APP=C:\Program Files (x86)\bilibili"
if "%APP%"=="" (
  echo [错误] 没找到哔哩哔哩安装目录，请把安装目录拖到本文件上再运行。
  pause
  exit /b 1
)

set "RES=%APP%\resources"
if not exist "%RES%\app.asar.orig" (
  echo [错误] 没找到备份 app.asar.orig，可能已经恢复过，或备份被删除了。
  pause
  exit /b 1
)

echo 正在关闭哔哩哔哩...
taskkill /f /im "哔哩哔哩.exe" >nul 2>nul
taskkill /f /im "bilibili.exe" >nul 2>nul
timeout /t 4 /nobreak >nul

echo 正在还原 app.asar ...
del /f /q "%RES%\app.asar" >nul 2>nul
ren "%RES%\app.asar.orig" "app.asar"

if exist "%RES%\app.asar.unpacked.orig" (
  rd /s /q "%RES%\app.asar.unpacked" >nul 2>nul
  ren "%RES%\app.asar.unpacked.orig" "app.asar.unpacked"
)

echo 正在重新启动哔哩哔哩...
start "" "%APP%\哔哩哔哩.exe"
echo 已恢复原版。
timeout /t 3 /nobreak >nul
exit /b 0