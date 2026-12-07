@echo off
setlocal
title Ing 360
cd /d "%~dp0"

echo.
echo  ==== Ing 360 - Control de ingresos y gastos ====
echo.

rem Por si Node.js ya se instalo pero esta ventana aun no lo reconoce
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"

rem 1) Node.js instalado?
where node >nul 2>nul
if errorlevel 1 goto :sinnode

:version
rem 2) Version 22.5 o superior? (necesaria para node:sqlite)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)"
if errorlevel 1 goto :viejo

rem 3) Dependencias
if exist "node_modules\express" goto :arrancar
echo  Instalando dependencias por primera vez, espera un momento...
call npm install
if errorlevel 1 goto :sindeps

:arrancar
rem 4) El servidor abre el navegador cuando ya esta listo.
echo  Iniciando el servidor... No cierres esta ventana mientras uses el sistema.
echo.
set ING360_OPEN=1
call npm start
goto :fin

:sinnode
echo  No se encontro Node.js en este equipo. Es necesario para usar Ing 360.
choice /c SN /m "  Quieres instalarlo ahora automaticamente"
if errorlevel 2 goto :manual
goto :instalar

:viejo
for /f %%v in ('node --version') do set NODEV=%%v
echo  Tienes Node.js %NODEV% y Ing 360 necesita la version 22.5 o superior.
choice /c SN /m "  Quieres actualizarlo ahora automaticamente"
if errorlevel 2 goto :manual
goto :instalar

:instalar
where winget >nul 2>nul
if errorlevel 1 goto :sinwinget
echo.
echo  Instalando Node.js LTS con winget. Si Windows pide permiso de administrador, acepta.
winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-source-agreements --accept-package-agreements
if errorlevel 1 winget upgrade --id OpenJS.NodeJS.LTS -e --source winget --accept-source-agreements --accept-package-agreements
set "PATH=%ProgramFiles%\nodejs;%PATH%"
where node >nul 2>nul
if errorlevel 1 goto :reabrir
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)"
if errorlevel 1 goto :reabrir
echo  Node.js instalado correctamente.
echo.
goto :version

:sinwinget
echo.
echo  [ERROR] Este Windows no tiene winget (Instalador de aplicaciones).
echo  Instalalo desde la Microsoft Store buscando "Instalador de aplicaciones",
echo  o instala Node.js a mano desde https://nodejs.org
goto :fin

:reabrir
echo.
echo  Node.js se instalo, pero esta ventana todavia no lo reconoce.
echo  Cierra esta ventana y vuelve a abrir "Iniciar Ing360.bat".
goto :fin

:manual
echo.
echo  Instala la version LTS desde https://nodejs.org y vuelve a abrir este archivo.
goto :fin

:sindeps
echo  [ERROR] No se pudieron instalar las dependencias. Revisa tu conexion a internet.

:fin
echo.
pause
