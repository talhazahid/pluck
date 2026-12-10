@echo off
setlocal
set "PLUCK_APP=%~dp0apps\desktop"
if not exist "%PLUCK_APP%\out\renderer\index.html" (
  echo Build Pluck with pnpm build before launching.
  pause
  exit /b 1
)
if not exist "%PLUCK_APP%\node_modules\electron\dist\electron.exe" (
  echo Install the workspace dependencies with pnpm install.
  pause
  exit /b 1
)
start "" "%PLUCK_APP%\node_modules\electron\dist\electron.exe" "%PLUCK_APP%"
