@echo off
rem ---------------------------------------------------------------------------
rem  Parivar launcher for Windows.
rem
rem  Double-click it, or run it from cmd / PowerShell. It finds the bash that
rem  ships with Git for Windows (by asking git.exe where it lives) and hands
rem  over to run.sh in the same folder, which asks what to run and on which port.
rem  Any arguments are passed straight through:
rem
rem      run.cmd --mode dev --port 3000 --kill
rem      run.cmd --help
rem
rem  All the logic is in run.sh so Windows, Linux and macOS run the same
rem  thing. Usage: run.cmd --help
rem ---------------------------------------------------------------------------
setlocal EnableExtensions

set "SCRIPT_DIR=%~dp0"
set "BASH_EXE="

rem 1) Ask git itself. `git --exec-path` prints <Git>\mingw64\libexec\git-core,
rem    so the install root is three levels up and bash is <Git>\bin\bash.exe.
rem    This works wherever Git was installed, with no path guessed.
where git.exe >nul 2>nul
if not errorlevel 1 (
    for /f "usebackq delims=" %%G in (`git.exe --exec-path 2^>nul`) do (
        for %%R in ("%%G\..\..\..") do (
            if exist "%%~fR\bin\bash.exe" set "BASH_EXE=%%~fR\bin\bash.exe"
        )
    )
)

rem 2) git.exe is not on PATH (or is a different distribution): the usual places.
if not defined BASH_EXE if exist "%ProgramFiles%\Git\bin\bash.exe" set "BASH_EXE=%ProgramFiles%\Git\bin\bash.exe"
if not defined BASH_EXE if exist "%ProgramFiles(x86)%\Git\bin\bash.exe" set "BASH_EXE=%ProgramFiles(x86)%\Git\bin\bash.exe"
if not defined BASH_EXE if exist "%LocalAppData%\Programs\Git\bin\bash.exe" set "BASH_EXE=%LocalAppData%\Programs\Git\bin\bash.exe"

if not defined BASH_EXE (
    echo.
    echo   Could not find Git for Windows ^(git.exe / bash.exe^).
    echo   Install it from https://git-scm.com/download/win and run this again.
    echo.
    pause
    exit /b 1
)

rem --login gives run.sh the normal Git Bash PATH (node, npm, curl, netstat);
rem CHERE_INVOKING stops the login profile from cd-ing to the home directory.
set "CHERE_INVOKING=1"
set "MSYSTEM=MINGW64"
"%BASH_EXE%" --login "%SCRIPT_DIR%run.sh" %*
set "EXIT_CODE=%ERRORLEVEL%"

rem Double-clicked windows close the moment the script ends, taking the reason
rem with them. Keep the window when something failed, and when no arguments
rem were given (the interactive, double-click case).
if not "%EXIT_CODE%"=="0" (
    echo.
    echo   Exited with code %EXIT_CODE%.
    pause
) else if "%~1"=="" (
    pause
)
endlocal & exit /b %EXIT_CODE%
