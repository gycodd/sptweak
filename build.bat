@echo off
cd /d "%~dp0"
taskkill /f /im Spotify.exe >nul 2>&1
if not exist bin mkdir bin
g++ -shared -O2 -static -o bin\sptweak.dll src\sptweak.cpp -lws2_32 -lpsapi -lgdiplus -lole32 -lurlmon -luser32 -lgdi32 -lcrypt32 -lshlwapi -lshell32
if errorlevel 1 (echo [!] Build failed) else (echo [+] bin\sptweak.dll is ready)
pause
