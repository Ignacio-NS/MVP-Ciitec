# Guía: levantar modelos de IA locales (on-premise)

**SITREP · CAJANEI Systems · noviembre 2026**

Esta guía explica cómo hacer que el sistema genere los SITREP con un modelo de IA que corre
**dentro del propio servidor**, sin enviar ningún documento a servicios externos (Google,
DeepSeek, Groq, OpenAI, Anthropic). Es la única configuración apta para información
**Reservada o Secreta**: en la pantalla *Motor de IA* aparece con resguardo **MÁXIMO**.

> **En una frase:** el sistema corre 100 % on-premise con modelos de pesos abiertos. Ningún
> documento sale de la red: el modelo vive en el servidor del Ejército, dentro de su red interna.

---

## 1. Cómo se conecta el sistema a un modelo local

El motor de IA del sistema es intercambiable: habla con cualquier servidor que ofrezca la
**API compatible con OpenAI** (`/v1/chat/completions`). Todos los servidores de esta guía la
ofrecen, así que **no hay que cambiar código**: solo se indica la dirección (URL) y el nombre
del modelo en *Motor de IA → Cambiar motor de IA → Modelo local (Ollama / vLLM)*.

| Dónde corre el modelo | URL que se ingresa en el sistema |
|---|---|
| Servicio `ollama` del sistema (Docker, recomendado) | `http://ollama:11434/v1` |
| Servicio `vllm` del sistema (Docker, servidor con GPU) | `http://vllm:8000/v1` |
| Ollama instalado en el mismo PC (fuera de Docker) | `http://host.docker.internal:11434/v1` |
| LM Studio en el mismo PC | `http://host.docker.internal:1234/v1` |
| llama.cpp (`llama-server`) en el mismo PC | `http://host.docker.internal:8080/v1` |
| Cualquiera de ellos en otro servidor de la red | `http://<IP-del-servidor>:<puerto>/v1` |

---

## 2. Qué servidor de modelos usar

| Escenario | Recomendado | Por qué |
|---|---|---|
| Desarrollo, pruebas y demo (un PC con o sin GPU) | **Ollama** | Se levanta con un script, descarga modelos con un comando y el sistema lo administra desde *Motor de IA* (lista y descarga modelos). |
| Producción en servidor con GPU NVIDIA dedicada | **vLLM** | Mucho más rendimiento con varios usuarios a la vez (batching continuo, multi-GPU). Más exigente de instalar. |
| Hardware modesto, sin GPU | **Ollama** o **llama.cpp** con un modelo chico cuantizado | Ambos corren en CPU. Ollama usa llama.cpp por dentro y es más fácil de operar. |
| El equipo quiere probar modelos con interfaz gráfica | **LM Studio** (o Jan) | Sin terminal. Sirve para evaluar, no para producción. |

También son compatibles **LocalAI** y **Hugging Face TGI**, porque ofrecen la misma API. No se
incluyen en el despliegue porque Ollama y vLLM cubren los dos escenarios que se necesitan.

---

## 3. Qué modelo usar según el hardware

Modelos de pesos abiertos **disponibles hoy** en Ollama (verificado en noviembre de 2026).
La regla es elegir un modelo que use **como máximo la mitad de la memoria de la GPU**: así el
equipo sigue usable (Docker, navegador, otras aplicaciones) y el modelo cabe entero en la GPU,
que es lo que lo hace rápido. El script `levantar_ia_local` aplica esta regla solo.

| Memoria de la GPU (VRAM) | Modelo (Ollama) | Descarga | VRAM con 16k de ventana | Evidencia en nuestras pruebas |
|---|---|---|---|---|
| Sin GPU o menos de 6 GB | `qwen3:1.7b` | 1,4 GB | ≈ 3 GB (RAM) | Verificación del sistema: **COMPATIBLE**. |
| 6–13 GB (RTX 3060 12 GB, 4060, 4070) | **`qwen3:4b`** | 2,5 GB | ≈ 5 GB | — |
| 14–21 GB (RTX 4080 / A4000) | `qwen3:8b` | 5,2 GB | ≈ 8 GB | — |
| 22–39 GB (RTX 3090 / 4090 / A5000) | `gpt-oss:20b` | 13 GB | ≈ 15 GB | 95 % de calidad en la QA de noviembre (mismos pesos, vía Groq). |
| 40 GB o más (servidor) | `qwen3.8:27b` | 17 GB | ≈ 20 GB | 100 % de calidad y 99,5 % de cifras correctas en la QA. |
| Servidor 80 GB (A100 / H100) | `gpt-oss:120b` | 65 GB | ≈ 70 GB | 97,5–100 % de calidad en la QA. |

Con más memoria libre se puede subir un escalón (p. ej. `qwen3:8b` en una GPU de 12 GB), pero
el PC queda más justo. Los modelos chicos redactan peor que los grandes: para la demo sirven;
para producción conviene un servidor con `gpt-oss:20b` o superior.

**Prueba de integración real (esta semana):** se levantó Ollama 0.40.15 sin GPU y se conectó
el sistema con el modelo mínimo `qwen3:1.7b`. La verificación del sistema (JSON, extracción
de hechos, redacción y respeto de cifras) dio **COMPATIBLE**. Con 2 núcleos de CPU tardó
9 minutos: en un servidor con GPU el mismo proceso toma segundos.

> **Sobre modelos más antiguos** (Mistral 7B, Llama 3.1 8B, Qwen 2.5 7B, Phi-3.5): siguen
> disponibles y funcionan con el sistema, pero son de la generación 2024. Para la misma
> memoria, `qwen3:8b`, `qwen3:14b`, `gemma4:12b` y `gpt-oss:20b` siguen mejor las
> instrucciones y entregan el JSON estructurado con menos errores.

---

## 4. Paso a paso A — Ollama en Docker (recomendado)

### Requisitos

- Docker Desktop (Windows, con WSL2) o Docker Engine (Linux) con el sistema ya funcionando.
- Con GPU NVIDIA: driver al día. En Linux, además, `nvidia-container-toolkit`.
- Si existe el contenedor `ollama-bench` (lo creó el script de pruebas de motores), **deténgalo**
  para que no ocupe la memoria de la GPU: `docker stop ollama-bench`.

### Levantar con un doble clic

```bat
scripts\levantar_ia_local.bat
```

(En Linux: `scripts/levantar_ia_local.sh`.)

El script:

1. Detecta si hay GPU NVIDIA y cuánta memoria tiene.
2. Levanta el servicio `ollama` del sistema (con GPU si la hay).
3. Descarga el modelo adecuado a esa memoria (o el que se indique: `scripts\levantar_ia_local.bat qwen3:14b`).
4. Muestra qué ingresar en el sistema.

### Levantar a mano (equivalente)

```bash
# Solo CPU
docker compose --profile ia-local up -d ollama
# Con GPU NVIDIA
docker compose -f docker-compose.yml -f docker-compose.gpu.yml --profile ia-local up -d ollama

docker compose exec ollama ollama pull gpt-oss:20b   # descargar el modelo
docker compose exec ollama ollama list               # modelos descargados
docker compose exec ollama nvidia-smi                # ¿el contenedor ve la GPU?
```

### Cuidar el equipo

El servicio `ollama` viene con topes para no saturar un PC de trabajo (se cambian en el `.env`):

| Variable | Por defecto | Qué hace |
|---|---|---|
| `OLLAMA_CONTEXT_LENGTH` | 16384 | Ventana de contexto. Más ventana = más memoria. |
| `OLLAMA_NUM_PARALLEL` | 1 | Peticiones simultáneas. Cada una suma memoria. |
| `OLLAMA_KEEP_ALIVE` | 5m | Libera la GPU tras 5 minutos sin uso. |
| `OLLAMA_MEM_LIMIT` / `OLLAMA_CPUS` | 8g / 4 | Tope de RAM y de núcleos del contenedor. |
| `OLLAMA_IMAGE` | ollama/ollama:0.40.15 | Si ya hay una imagen de Ollama descargada (p. ej. `ollama/ollama:latest`), usarla evita bajar ~3 GB. |

Para apagar la IA local y liberar todo: `docker compose stop ollama`.

### Activarlo en el sistema

1. Entrar con el usuario **admin** y abrir **Motor de IA → Cambiar motor de IA**.
2. Proveedor: **Modelo local (Ollama / vLLM)**.
3. URL: `http://ollama:11434/v1`.
4. Modelo: elegir de la lista (son los descargados). Para uno nuevo, escribir su nombre (p. ej. `qwen3:14b`) y usar el botón **Descargar «…» en el servidor**.
5. Ventana de contexto: `16384` (debe coincidir con `OLLAMA_CONTEXT_LENGTH`).
6. **Verificar modelo**: corre un parte de prueba ficticio (JSON, hechos, resumen y cifras) y da un veredicto.
7. **Activar**. Desde la siguiente generación, los SITREP se redactan con el modelo local.

También se puede dejar fijo en el `.env`:

```ini
LLM_PROVIDER=local
LOCAL_LLM_BASE_URL=http://ollama:11434/v1
LOCAL_LLM_MODEL=qwen3:4b
LLM_CONTEXT_TOKENS=16384
OLLAMA_CONTEXT_LENGTH=16384
```

---

## 5. Paso a paso B — vLLM (servidor de producción con GPU)

```bash
docker compose -f docker-compose.yml -f docker-compose.vllm.yml --profile ia-vllm up -d vllm
docker compose logs -f vllm      # esperar "Application startup complete"
```

- Modelo por defecto: `openai/gpt-oss-20b` (Hugging Face), publicado como `gpt-oss-20b`.
  Se cambia en el `.env` con `VLLM_MODEL`, `VLLM_SERVED_NAME` y `VLLM_MAX_LEN`
  (p. ej. `VLLM_MODEL=Qwen/Qwen3-14B`).
- En el sistema: URL `http://vllm:8000/v1`, modelo `gpt-oss-20b`, ventana `32768`.
- vLLM necesita GPU NVIDIA con memoria suficiente para el modelo completo.

---

## 6. Paso a paso C — Servidor instalado en el PC (sin Docker)

Útil para pruebas del equipo. El sistema llega al PC con `host.docker.internal`.

- **Ollama para Windows:** instalarlo desde ollama.com, ejecutar `ollama pull qwen3:8b` y
  definir la variable de entorno `OLLAMA_CONTEXT_LENGTH=32768` antes de abrirlo.
  URL: `http://host.docker.internal:11434/v1`.
- **LM Studio:** descargar un modelo, ir a *Developer → Start server* (puerto 1234) y fijar
  el *context length* en 32768. URL: `http://host.docker.internal:1234/v1`.
- **llama.cpp:** `llama-server -m modelo.gguf -c 32768 --host 0.0.0.0 --port 8080`.
  URL: `http://host.docker.internal:8080/v1`.

> Si Ollama está instalado en el PC **y** se levanta el servicio `ollama` del sistema,
> ambos compiten por la GPU. Use uno solo.

---

## 7. Instalación sin internet (red aislada)

1. En un equipo **con** internet, descargar el modelo:
   `docker compose --profile ia-local up -d ollama` y luego `docker compose exec ollama ollama pull gpt-oss:20b`.
2. Exportar el volumen con los modelos:
   `docker run --rm -v mvp-ciitec_ollama_data:/m -v %cd%:/out alpine tar czf /out/modelos.tgz -C /m .`
3. Llevar `modelos.tgz` y las imágenes Docker (`docker save ollama/ollama:0.40.15 -o ollama.tar`)
   al servidor aislado, cargarlas (`docker load -i ollama.tar`) y restaurar el volumen con el
   comando inverso (`tar xzf`).
4. Para vLLM: copiar la caché de Hugging Face al volumen `vllm_cache` y poner `HF_HUB_OFFLINE=1`.

---

## 8. Problemas frecuentes

| Síntoma | Causa | Solución |
|---|---|---|
| El SITREP sale incompleto o "olvida" documentos | La ventana de contexto de Ollama es menor que lo que se envía (Ollama corta sin avisar) | `OLLAMA_CONTEXT_LENGTH` (16384) y la misma cifra en *Ventana de contexto* del Motor de IA. |
| Muy lento | Corre en CPU, o el modelo no cabe en la GPU | Ver `docker compose exec ollama ollama ps` (columna PROCESSOR). Usar un modelo más chico o el override de GPU. |
| "El servicio no respondió a tiempo" | Modelo grande en hardware justo | Subir *Timeout por llamada (s)* en el Motor de IA (p. ej. 600). |
| "No está descargado en el servidor local" | El modelo no existe en Ollama | Botón **Descargar «…» en el servidor** o `docker compose exec ollama ollama pull <modelo>`. |
| El modelo chico falla al redactar todo de una vez | Ventana chica | El sistema lo redacta solo **por secciones** (modo automático con ventana < 32k). |
| `could not select device driver "nvidia"` | Docker no ve la GPU | Actualizar el driver NVIDIA; en Linux instalar `nvidia-container-toolkit`. |

---

## 9. Para la presentación

- **Soberanía de datos:** ningún documento sale de la red institucional; el modelo y los
  datos quedan en el servidor del Ejército.
- **Sin dependencia de un proveedor:** el mismo sistema funciona con Ollama, vLLM, llama.cpp
  o LM Studio, y con cualquier modelo de pesos abiertos, sin cambiar código.
- **Probado:** la verificación del sistema dio *COMPATIBLE* con un modelo local, y los modelos
  abiertos recomendados (gpt-oss, Qwen3.8) alcanzaron 95–100 % de calidad en la QA de noviembre.
- **Escalable:** se parte con Ollama en un PC con GPU y se pasa a vLLM en un servidor dedicado
  cuando haya más usuarios, cambiando solo la URL en el *Motor de IA*.
