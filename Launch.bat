@echo off
setlocal
cd /d "%~dp0frontend"
if not exist "node_modules\@angular\core" (
  call npm.cmd ci --cache .npm-cache
  if errorlevel 1 goto failed
)
call npm.cmd start -- --open
if errorlevel 1 goto failed
exit /b 0
:failed
echo LeatherCad could not start. Check Node.js and npm output.
pause
exit /b 1
