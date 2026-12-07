@echo off
setlocal
title Ing 360
cd /d "%~dp0"

echo.
echo  ==== Ing 360 - Control de ingresos y gastos ====
echo.

rem 1) Node.js instalado?
where node >nul 2>nul
if errorlevel 1 goto :sinnode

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
echo  [ERROR] No se encontro Node.js en este equipo.
echo  Instala la version LTS desde https://nodejs.org y vuelve a abrir este archivo.
echo  Si ya lo instalaste, reinicia la computadora para que Windows lo reconozca.
goto :fin

:viejo
for /f %%v in ('node --version') do set NODEV=%%v
echo  [ERROR] Tienes Node.js %NODEV% y se necesita 22.5 o superior.
echo  Descarga la version LTS desde https://nodejs.org e instalala encima.
goto :fin

:sindeps
echo  [ERROR] No se pudieron instalar las dependencias. Revisa tu conexion a internet.

:fin
echo.
pause
