@echo off
setlocal
set "kalpaayana=%~dp0bin\Release\net10.0-windows\KalpaAyana.exe"
if exist "%kalpaayana%" goto launch

dotnet build "%~dp0KalpaAyana.csproj" -c Release --nologo
if errorlevel 1 (
    echo.
    echo KalpaAyana could not build. See README.md for the Windows prerequisites.
    pause
    exit /b 1
)

:launch
start "" "%kalpaayana%" %*
