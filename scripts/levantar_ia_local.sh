#!/usr/bin/env bash
# Levanta la IA LOCAL del sistema (Ollama en Docker) y descarga el modelo.
# Ningún documento sale del servidor. Guía: docs/GUIA_MODELOS_LOCALES.md
#   scripts/levantar_ia_local.sh             (elige el modelo según la GPU)
#   scripts/levantar_ia_local.sh qwen3:14b   (modelo a elección)
set -euo pipefail
cd "$(dirname "$0")/.."
MODELO="${1:-}"
COMPOSE=(docker compose)
VRAM_GB=0
if command -v nvidia-smi >/dev/null 2>&1; then
  VRAM_MB=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits | head -1 | tr -d ' ')
  VRAM_GB=$(( VRAM_MB / 1024 ))
  COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.gpu.yml)
  echo "GPU NVIDIA detectada: ${VRAM_GB} GB de VRAM."
else
  echo "GPU NVIDIA: no detectada. Se usará solo CPU (más lento)."
fi
if [ -z "$MODELO" ]; then
  # Como máximo la mitad de la VRAM: el equipo sigue usable.
  MODELO=qwen3:1.7b
  [ "$VRAM_GB" -ge 6 ] && MODELO=qwen3:4b
  [ "$VRAM_GB" -ge 14 ] && MODELO=qwen3:8b
  [ "$VRAM_GB" -ge 22 ] && MODELO=gpt-oss:20b
  [ "$VRAM_GB" -ge 40 ] && MODELO=qwen3.8:27b
fi
echo "Modelo: $MODELO"
"${COMPOSE[@]}" --profile ia-local up -d ollama
for i in $(seq 1 24); do docker compose exec -T ollama ollama list >/dev/null 2>&1 && break; sleep 5; done
docker compose exec ollama ollama pull "$MODELO"
[ "$VRAM_GB" -gt 0 ] && docker compose exec -T ollama nvidia-smi --query-gpu=name,memory.total --format=csv || true
cat <<EOT

Listo. En el sistema (usuario admin): Motor de IA > Cambiar motor de IA
  Proveedor: Modelo local (Ollama / vLLM) · URL: http://ollama:11434/v1
  Modelo: $MODELO · Ventana de contexto: 16384  →  Verificar modelo  →  Activar
EOT
