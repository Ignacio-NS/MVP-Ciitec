@echo off
setlocal EnableDelayedExpansion
REM ======================================================================
REM  Levanta la IA LOCAL del sistema (Ollama en Docker) y descarga el modelo.
REM  Ningun documento sale del servidor. Guia: docs\GUIA_MODELOS_LOCALES.md
REM
REM  Uso:  scripts\levantar_ia_local.bat            (elige el modelo segun la GPU)
REM        scripts\levantar_ia_local.bat qwen3:14b  (modelo a eleccion)
REM ======================================================================
cd /d "%~dp0\.."
set "MODELO=%~1"
set "COMPOSE=docker compose"
set "VRAM=0"

REM --- 1) GPU NVIDIA? (nvidia-smi viene con el driver) ---
where nvidia-smi >nul 2>&1
if not errorlevel 1 (
  for /f "tokens=1" %%v in ('nvidia-smi --query-gpu^=memory.total --format^=csv^,noheader^,nounits') do set "VRAM=%%v"
  set "COMPOSE=docker compose -f docker-compose.yml -f docker-compose.gpu.yml"
)
set /a VRAM_GB=!VRAM!/1024
if "!VRAM!"=="0" (echo GPU NVIDIA: no detectada. Se usara solo CPU ^(mas lento^).) else (echo GPU NVIDIA detectada: !VRAM_GB! GB de VRAM.)

REM --- 2) Modelo segun la memoria disponible (si no se indico uno) ---
if "%MODELO%"=="" (
  REM Se elige un modelo que use como maximo la mitad de la VRAM: el PC sigue usable.
  set "MODELO=qwen3:1.7b"
  if !VRAM_GB! GEQ 6 set "MODELO=qwen3:4b"
  if !VRAM_GB! GEQ 14 set "MODELO=qwen3:8b"
  if !VRAM_GB! GEQ 22 set "MODELO=gpt-oss:20b"
  if !VRAM_GB! GEQ 40 set "MODELO=qwen3.8:27b"
)
echo Modelo: !MODELO!

REM --- 3) Docker ---
:espera
docker info >nul 2>&1
if errorlevel 1 (
  echo Esperando a Docker Desktop...
  timeout /t 5 /nobreak >nul
  goto espera
)

echo === Levantando Ollama ===
!COMPOSE! --profile ia-local up -d ollama
if errorlevel 1 ( echo No se pudo levantar Ollama. & pause & exit /b 1 )

set /a N=0
:sano
docker compose exec -T ollama ollama list >nul 2>&1
if errorlevel 1 (
  set /a N+=1
  if !N! GEQ 24 ( echo Ollama no respondio. Revise: docker compose logs ollama & pause & exit /b 1 )
  timeout /t 5 /nobreak >nul
  goto sano
)

echo === Descargando !MODELO! (solo la primera vez; puede tardar varios minutos) ===
docker compose exec ollama ollama pull !MODELO!
if errorlevel 1 ( echo No se pudo descargar el modelo. Revise el nombre en https://ollama.com/library & pause & exit /b 1 )

if not "!VRAM!"=="0" (
  echo === GPU vista desde el contenedor ===
  docker compose exec -T ollama nvidia-smi --query-gpu=name,memory.total --format=csv
)

echo.
echo ======================================================================
echo  Listo. Ahora en el sistema (https://localhost) con el usuario admin:
echo    Motor de IA ^> Cambiar motor de IA
echo      Proveedor:            Modelo local (Ollama / vLLM)
echo      URL:                  http://ollama:11434/v1
echo      Modelo:               !MODELO!
echo      Ventana de contexto:  16384
echo    Verificar modelo  y luego  Activar
echo ======================================================================
pause
