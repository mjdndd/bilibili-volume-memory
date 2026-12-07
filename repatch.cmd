@echo off
chcp 65001 >nul
title 哔哩哔哩音量补丁 - 重新注入
setlocal

set "NODE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE%" (
  for /f "delims=" %%i in ('where node 2^>nul') do (
    if not defined NODE_ALT set "NODE_ALT=%%i"
  )
  if defined NODE_ALT set "NODE=%NODE_ALT%"
)
if not exist "%NODE%" (
  echo.
  echo [错误] 没找到 Node.js，请先安装：https://nodejs.org
  echo.
  pause
  exit /b 1
)

"%NODE%" "%~dp0repatch.js" %*
echo.
pause