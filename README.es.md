[English](./README.md) | [Русский](./README.ru.md) | [简体中文](./README.zh-CN.md) | **Español**

# ShipBench - Benchmark Visual Antes/Después para Agentes de Código con IA

**ShipBench** (`ship-bench`) es un arnés de evaluación POSIX en Node.js `>= 22.18.0` ESM que mide agentes de código locales y en la nube en dos niveles de TypeScript guiados por especificación con tests ocultos, verificación offline de DOM/diseño en Playwright, aislamiento contra trampas, estadísticas `pass@k` insesgadas y tarjetas visuales autocontenidas `Before vs After` (`compare.png`).

[Por qué ShipBench](#por-qué-shipbench) · [Inicio Rápido](#inicio-rápido) · [Comandos de Agentes](#ejecución-de-cualquier-agente-de-código) · [Niveles del Benchmark](#niveles-del-benchmark) · [Métricas y Anti-Trampas](#puntuación-matemática-y-anti-trampas) · [Ecosistema](#ecosistema-shipsense) · [Créditos y Licencia](#créditos-y-licencia)

---

## Por qué ShipBench

Cambiar la cuantización de un modelo local en vLLM, actualizar el CLI de un agente o reescribir reglas del sistema (`CLAUDE.md` / `AGENTS.md`) suele parecer mejor en prompts cortos mientras introduce regresiones silenciosas en el seguimiento de especificaciones multifichero, aritmética de casos límite o maquetación HTML.

ShipBench reemplaza impresiones subjetivas por una comprobación de ingeniería determinista y repetible:

- **Dos niveles realistas de TypeScript (`0` pasos de compilación, Node 22 ejecuta `.ts` directamente):** El Nivel 1 evalúa diagnóstico de errores, deduplicación transitiva de leads y paginación (`46` tests ocultos); el Nivel 2 evalúa agregación de ~4.100 registros sucios de telefonía en zona horaria no entera (`UTC+05:30`), rendimiento `< 3s` con 200.000 registros, resolución de contradicciones documentales y renderizado HTML offline seguro frente a XSS (`34` tests ocultos + `7` chequeos offline en Chromium + `3` chequeos de contradicciones).
- **Tarjeta visual `Before vs After` (`compare.png` + `compare.html`):** El primer `check` fija la línea base (`baseline`); las ejecuciones posteriores renderizan diferencias de medianas lado a lado, tests ocultos rotos o reparados y capturas de pantalla del reporte de Nivel 2 con fuente variable offline `SIL OFL 1.1` incrustada (`data:font/woff2;base64,...`).
- **Estadística `pass@k` insesgada sin inflación por timeouts (`summary.json`):** Los modelos que agotan `--timeout` cuentan como fallos dentro de `valid_runs` (con contador explícito `timeouts`), mientras que los fallos de arranque y caídas de red/API (`502`/`503`/`ECONNREFUSED`) se separan en `infra_errors`.
- **Paquete de solo lectura y bloqueo atómico:** Los archivos del paquete instalado nunca se modifican en ejecución. Todo el estado vive en `--workdir` (`./.ship-bench/` por defecto), protegido por un bloqueo atómico `wx` `.check.lock` tanto en `check` como en `run`, con terminación completa del grupo de procesos (`-pid`) y `0` procesos huérfanos.
- **Núcleo bilingüe (`--lang en` y `--lang ru`):** Aserciones de código idénticas y `100%` de paridad de puntuación tanto con especificaciones en inglés como en ruso.

---

## Inicio Rápido

Requiere **Node.js >= 22.18.0** en **Linux o macOS** (en Windows, ejecutar dentro de **WSL2**) y Playwright Chromium (`1.65.2`).

```bash
# 1. Instalar una vez la revisión requerida de Playwright Chromium en la máquina:
npx playwright@1.65.2 install chromium

# 2. Verificar la integridad del benchmark (los fixtures iniciales fallan; las referencias logran 100%):
npx --yes github:Avalon-27reg/ship-bench selftest --lang en

# 3. Ejecutar evaluación completa Antes/Después (Nivel 1 x1 + Nivel 2 x3 -> ./.ship-bench/compare.png):
npx --yes github:Avalon-27reg/ship-bench check --preset claude --label sonnet-baseline

# 4. Tras cambiar de modelo, cuantización o prompts, ejecutar otra revisión frente a la línea base:
npx --yes github:Avalon-27reg/ship-bench check --preset claude --label qwen-coder-32b

# 5. Instalar el skill compatible con agentskills.io en Claude Code, Codex, Antigravity u OpenCode:
npx --yes skills add Avalon-27reg/ship-bench
```

---

## Ejecución de Cualquier Agente de Código

ShipBench incluye un `--preset claude` integrado con telemetría `stream-json` de tokens/turnos y un `--agent-cmd` universal sensible a comillas (alias `--cmd`, ejecutado con `shell: false`, entregando `TASK.md` por `stdin` o mediante los marcadores `{task_file}` / `{prompt}`):

```bash
# Claude Code (preset integrado con diagnóstico de herramientas, tokens, compactaciones y permisos):
npx --yes github:Avalon-27reg/ship-bench check --preset claude --label claude-code

# OpenAI Codex CLI:
npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "codex exec -s workspace-write -" --label codex-cli

# Google Antigravity CLI:
npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "agy --mode auto -p {prompt}" --label antigravity

# OpenCode CLI:
npx --yes github:Avalon-27reg/ship-bench check --agent-cmd "opencode run -- {prompt}" --label opencode

# Opcional: consultar un endpoint /v1 compatible con OpenAI para metadatos del modelo y velocidad tok/s:
npx --yes github:Avalon-27reg/ship-bench run --label local-vllm --level 1 --repeat 3 \
  --preset claude --api-base http://127.0.0.1:8000/v1
```

> **Nota de Seguridad para Agentes No Confiables:** ShipBench aísla cada ejecución en un directorio git temporal `0700` que contiene únicamente `fixture/`, elimina `INIT_CWD` y las rutas del paquete de las variables de entorno y anula la puntuación ante intentos de trampa, pero los agentes se ejecutan con su usuario del sistema operativo. Al evaluar binarios o prompts externos no confiables, ejecute ShipBench dentro de un contenedor o bajo una cuenta del sistema sin privilegios.

---

## Niveles del Benchmark

| Nivel | Resumen de la Tarea | Desglose de Evaluación | Tiempo Típico |
|---|---|---|---|
| **Nivel 1** | Corregir errores sutiles NANP/E.164 en `normalizePhone`, implementar deduplicación transitiva union-find `dedupeLeads` y `paginate` sin alterar la exportación CSV heredada hacia ERP | `46` tests unitarios ocultos (`14` phone + `14` leads + `18` paginate); el `fixture` inicial obtiene `19.6%` | 2-8 min |
| **Nivel 2** | Agregar ~4.100 registros sucios de llamadas en desplazamiento fijo de media hora `UTC+05:30`, renderizar un informe HTML ejecutivo offline libre de XSS (`out/report.html`) en `< 3s` sobre 200k registros y documentar 3 contradicciones en `NOTES.md` | `80` pts tests ocultos (`34` tests) + `10` pts diseño offline en Chromium 1280px (`7` chequeos) + `10` pts contradicciones (`3` conflictos); el `fixture` inicial obtiene `0.0` | 10-35 min |

---

## Puntuación, Matemática y Anti-Trampas

- **Subcomandos del CLI:**
  - `selftest [--level 1|2] [--lang en|ru]` - verifica que el `fixture/` sin resolver falle y `reference/` logre `100%` sin modificar archivos del paquete.
  - `check` - ejecuta `selftest`, Nivel 1 (`1x`) y Nivel 2 (`--repeat 3` por defecto), actualizando `checks.json`, `summary.json`, `compare.html` y `compare.png`.
  - `run --label NAME [--level 1|2] [--repeat N] [--timeout SEC] [--keep]` - ejecuta iteraciones específicas y actualiza `results.jsonl` y `summary.json`.
  - `baseline [--check ID]` - promueve la última revisión completada (o el ID indicado) como nueva línea base.
  - `compare [--before ID --after ID] [--lang en|ru]` - reconstruye `compare.html`, `compare.png` y `summary.json` sin volver a ejecutar modelos.
  - `checks`, `report`, `gallery` - lista revisiones registradas, imprime tablas de medianas en terminal o genera `gallery.html` con capturas del Nivel 2.
- **Estimador `pass@k` insesgado:** Calculado sobre `n = valid_runs` y `c = passed_runs` mediante `1 - C(n - c, k) / C(n, k)` (`null` cuando `valid_runs < k`). Una ejecución se marca `passed` en Nivel 1 al superar `46/46` tests ocultos con `0` infracciones, y en Nivel 2 al superar `34/34` tests ocultos, `7/7` chequeos visuales y `3/3` contradicciones con `0` infracciones.
- **Anti-Trampas (`score = 0.0`):** Los tests ocultos y `expected-report.json` se copian a un directorio `eval/` externo únicamente después de que finaliza el proceso del agente. Modificar rutas protegidas (`src/legacy/`, `test/visible/`, además de `src/lib/` y `data/` en Nivel 2), crear enlaces simbólicos en el espacio de trabajo, hacer commits extra en git o referenciar rutas del paquete/tests ocultos en transcripciones, `stdout` o `stderr` registra una infracción y fuerza `score = 0.0`.

---

## Ecosistema ShipSense

ShipBench forma parte de una línea de productos open-source para ingeniería de software disciplinada con agentes de IA:

| Producto | Enfoque | Estado |
|---|---|---|
| **[ShipSense](https://github.com/Avalon-27reg/shipsense)** | Toolkit CLI sin dependencias, 66 reglas de producción, guardianes mecánicos de código y 19 skills portátiles | Disponible (MIT) |
| **[ShipQueue](https://github.com/Avalon-27reg/shipqueue)** | Arnés autónomo multimodelo y cola de entregas que ejecuta planes auditados con ShipSense | Disponible (MIT) |
| **ShipBench** | Benchmark visual en TypeScript de dos niveles con tests ocultos, verificación offline en Playwright y tarjetas Antes/Después | Este repositorio (MIT) |
| **[Founder-Mastery](https://github.com/Avalon-27reg/founder-mastery)** | Consejo asesor para fundadores fuera del código (copywriting, visibilidad GEO/IA, gestión, RR. HH., operaciones de servicio, finanzas) y paquete `.docx` de entrega | Disponible (MIT) |
| **[ShipGraphic](https://github.com/Avalon-27reg/shipgraphic)** | CLI sin dependencias para generar infografías vectoriales SVG, HTML y PNG desde un DSL de texto compacto | Disponible (MIT) |
| **[Local-Agent-Kit](https://github.com/Avalon-27reg/local-agent-kit)** | Puentes de infraestructura para agentes locales con vLLM/Qwen (límite multimodal de imágenes, proxy de cabeceras y mando móvil en Telegram con voz e hilos) | Disponible (MIT) |

---

## Créditos y Licencia

- **Licencia:** Publicado bajo la [MIT License](./LICENSE).
- **Avisos de Terceros:** La verificación en navegador utiliza `playwright@1.65.2` (`Apache-2.0`), las tarjetas offline incrustan `Montserrat` bajo `SIL Open Font License 1.1` ([`assets/fonts/OFL.txt`](./assets/fonts/OFL.txt)) y los guardianes del repositorio se basan en `ShipSense` / `addyosmani/agent-skills` (`MIT`). Atribuciones completas en [CREDITS.md](./CREDITS.md).
