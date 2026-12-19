@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================
echo   Threads -^> TikTok Web App
echo   Dang khoi dong tai http://127.0.0.1:8000
echo ============================================

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8000"
uv run threads-crawler web
if errorlevel 1 (
  echo.
  echo [LOI] Khong chay duoc ung dung. Kiem tra lai uv sync hoac port 8000.
  pause
)
