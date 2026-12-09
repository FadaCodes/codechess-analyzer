# ♟ CodeChess

**Every code change is a move. Make it count.**

CodeChess revisa tus commits como una app de ajedrez analiza una partida:
- clasifica cada movimiento (Excelente, Bueno, Neutro, Dudoso, Error, Grave error);
- reconoce las jugadas que previenen problemas;
- señala los momentos clave;
- propone la **mejor jugada** donde te equivocaste.

Funciona sin configuración, sin red y sin API key. La IA es opcional.

> **In English:** CodeChess reviews your git commits the way a chess app reviews a
> game. It classifies every change (from *Excellent* to *Blunder*), highlights key
> moments and proposes the best move, using deterministic rules plus your project's
> TypeScript and ESLint. AI is optional: your coding agent (Claude Code, Codex, Kiro,
> Copilot…) or a local Ollama model, with no API key or usage fees. The CLI and the docs are in
> Spanish for now. Try it with `npx @fadacode/codechess-analyzer review HEAD`.

## Instalación

Requiere Node ≥ 22.12 y un repositorio git con código TypeScript o JavaScript.

```bash
npx @fadacode/codechess-analyzer review              # sin instalar nada: revisa tus cambios en stage
npm install --save-dev @fadacode/codechess-analyzer  # o instálalo en el proyecto (recomendado para equipos y CI)
```

## Uso

```bash
npx @fadacode/codechess-analyzer review                   # cambios en stage
npx @fadacode/codechess-analyzer review HEAD              # último commit
npx @fadacode/codechess-analyzer review main..HEAD        # toda la rama
npx @fadacode/codechess-analyzer review --mode balanced   # bloquea graves errores confirmados (código de salida 1)
npx @fadacode/codechess-analyzer review --format json     # salida estructurada para otras herramientas
npx @fadacode/codechess-analyzer review --verbose         # muestra también las jugadas neutras (o -v)
npx @fadacode/codechess-analyzer review --format html --out revision.html   # el reporte en otra ruta
```

Código de salida: `0` si la revisión terminó (en `advisory`, siempre); `1` si el modo
`balanced` bloqueó la partida; `2` si hubo un error de uso, de configuración o de git.

Así se ve la revisión de un commit que silencia un error de persistencia con un
`catch` vacío (salida real, en un repo de ejemplo sin `tsconfig.json`):

```
$ npx @fadacode/codechess-analyzer review HEAD --no-eslint
♟ CODECHESS · REVISIÓN DE PARTIDA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Partida: a087cc6..4deca4e · 1 movimiento(s) · 1 jugada(s)
Precisión: 80.9 %
Integraciones: ✗ TypeScript (ningún tsconfig.json incluye los archivos cambiados)  ·  ✗ ESLint (desactivado con --no-eslint)

1. 4deca4e  fix(orders): evitar crash al sincronizar pedidos  ?! DUDOSO
   ?! DUDOSO       src/order.sync.ts · syncOrder  Correctivo · pérdida 19.1
         − ROB-CATCH-001 · Error capturado y descartado (L7-9 · severidad media · confianza 0.85 · impacto 0.5)
           catch {
               // ignore
             }
           El error se captura y se descarta: el fallo desaparece sin dejar rastro y el código que sigue asume que todo salió bien.
           Sugerencia: Registrar el error con contexto y relanzarlo, o manejarlo de forma explícita (reintento, valor por defecto documentado).

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RESULTADO DE LA PARTIDA
  ! excelente 0  ·  ✓ bueno 0  ·  · neutro 0  ·  ?! dudoso 1  ·  ? error 0  ·  ?? grave error 0

  Momentos clave
  1. ?! DUDOSO src/order.sync.ts · syncOrder (pérdida 19.1)

Veredicto: REQUIERE REVISIÓN (modo advisory: informa, nunca bloquea)
```

### Cómo se lee

- **Movimiento:** un commit (o tus cambios en stage).
- **Jugada:** cada función, método, clase o bloque que cambió dentro del movimiento.
- **Clasificación** de cada jugada:

  | | Clasificación | Significa |
  |---|---|---|
  | `!` | Excelente | Lo que haría un revisor experto, con evidencia (p. ej. un arreglo con su test) |
  | `✓` | Bueno | Una mejora correcta |
  | `·` | Neutro | Nada notable en ningún sentido |
  | `?!` | Dudoso | Un riesgo en casos límite o una decisión que merece revisión |
  | `?` | Error | Un bug probable o una regresión en el flujo normal |
  | `??` | Grave error | Un riesgo crítico confirmable: un secreto, pérdida de datos, un agujero de seguridad |

- **Pérdida:** cuánto se aleja la jugada de la mejor jugada (0 = perfecta).
- **Precisión:** 100 % menos la pérdida promedio de la partida.
- **Modo** `advisory` (por defecto) solo informa. `balanced` termina con código 1 si
  hay un grave error confirmado por una regla; la IA nunca bloquea.

### Reporte visual

```bash
npx @fadacode/codechess-analyzer review main..HEAD --open    # --open sin --format genera el HTML y lo abre
```

Con IA (`--ai` o la respuesta de tu agente), el HTML se guarda siempre en
`.codechess/reports/` además del reporte en la terminal, así no hace falta repetir la
evaluación para verlo.

Un archivo HTML autocontenido con la revisión como en una app de ajedrez:
- animación entre el código anterior y el nuevo;
- la clasificación de cada jugada sobre la línea del problema;
- barra de evaluación y gráfico de la partida;
- qué hacer en cada caso y, cuando hay, la jugada sugerida con código;
- el mismo diseño que la landing, en tema oscuro o claro ([guía de diseño](https://github.com/FadaCodes/codechess-analyzer/blob/main/docs/GUIA_DE_DISENO.md)).

No hace peticiones a la red. Se guarda en `.codechess/reports/` (o donde indiques con
`--out`); CodeChess crea un `.gitignore` en `.codechess/` porque los reportes
contienen código de tu repositorio. Los secretos que CodeChess reconoce se redactan
también en los reportes, pero compártelos con criterio.

## Evaluación con IA (opcional): dos maneras, sin costo

Las reglas detectan lo verificable; la IA aporta contexto y la **mejor jugada**.
`npx @fadacode/codechess-analyzer ai doctor` te dice qué opciones tienes en tu equipo.

| Modo | Para quién | Costo |
|---|---|---|
| **Tu agente de código** | Ya usas Claude Code, Codex, Kiro, Copilot u otro | Sin API key: la evaluación la hace tu agente, dentro de tu plan |
| **Ollama (local)** | Sin agente, o para automatizar (CI, hooks) | Gratis; el código no sale de tu equipo |

**1. Tu agente de código.** CodeChess trae una skill genérica (formato abierto
[Agent Skills](https://agentskills.io)). Instálala en tu proyecto (una vez):

```bash
npx @fadacode/codechess-analyzer skill install
```

CodeChess detecta qué agentes usas en el repo, te muestra dónde quedaría la skill y
**pregunta antes de instalar**:

| Agente | Dónde queda |
|---|---|
| Claude Code | `.claude/skills/codechess-review/` |
| Codex y agentes del estándar | `.agents/skills/codechess-review/` |
| Kiro | `.kiro/skills/codechess-review/` |
| GitHub Copilot | `.github/skills/codechess-review/` |
| Otro (Cursor, Gemini CLI…) | `.agents/skills/codechess-review/` y le pides a tu agente que cree su propia versión |

Con Claude Code el flujo está probado de punta a punta; Codex, Kiro y Copilot usan el
mismo formato estándar, pero aún no se probaron uno por uno. Inclúyela en git para que
todo tu equipo la tenga al clonar el repo.

Después, en el chat de tu agente, dentro de tu repo, pídele «revisa mis cambios con
CodeChess» o invoca la skill (en Claude Code y Kiro):

```
/codechess-review              # cambios en stage (o HEAD)
/codechess-review main..HEAD   # una rama
```

Tu agente prepara el análisis con CodeChess, hace la evaluación y abre el reporte.
CodeChess no llama a ningún modelo ni necesita API key.

**2. Ollama (gratis, local).** Instala [Ollama](https://ollama.com), descarga el
modelo que te sugiera `ai doctor` y evalúa con `--ai` (no hace falta configurar nada):

```bash
ollama pull qwen2.5-coder:7b
npx @fadacode/codechess-analyzer review HEAD --ai --dry-run   # qué se enviaría y cuántos tokens ocupa (no envía nada)
npx @fadacode/codechess-analyzer review HEAD --ai
```

Con más memoria, modelos más grandes dan mejores resultados: 24 GB →
`qwen2.5-coder:14b`; 32 GB o más → `qwen2.5-coder:32b`. Para fijar uno, usa
`{ "ai": { "model": "qwen2.5-coder:14b" } }` en `codechess.config.json`.

**En los dos modos:**
- la IA solo se usa si tú lo pides (`--ai`, la skill o `CODECHESS_AI=1` en CI): la
  configuración del repositorio no puede activarla por sí sola;
- antes de enviar se redactan los secretos, y nunca se envían `.env*`, `*.pem`,
  `*.key`, claves SSH, `.npmrc` ni lo que pongas en `ai.exclude`;
- la IA nunca bloquea un commit;
- si una regla ya detectó algo en la misma línea, gana la regla.

## Reglas

| ID | Tipo | Qué detecta |
|---|---|---|
| `SEC-SECRET-001` | negativa | Credencial con formato conocido (AWS, GitHub, Anthropic, OpenAI, Stripe, Slack, Google, npm, GitLab, SendGrid, clave privada) |
| `SEC-SECRET-002` | negativa | Valor de alta entropía asignado a un nombre de credencial |
| `TS-DIAG-001` | negativa | Error de compilación de TypeScript introducido por el cambio |
| `LINT-001` | negativa | Problema reportado por el ESLint del proyecto |
| `ROB-CATCH-001` | negativa | Error capturado y descartado |
| `ROB-FLOAT-001` | negativa | Promesa sin await ni manejo de error |
| `PERF-AWAIT-001` | negativa | `await` dentro de un bucle |
| `TYPE-ANY-001` | negativa | `any` explícito o supresión de errores de tipo |
| `DEBUG-001` | negativa | `console.log` o `debugger` añadidos |
| `TEST-ONLY-001` | negativa | `.only` en un test |
| `PROPH-GUARD-001` | positiva | Cláusula de guarda que valida la entrada |
| `PROPH-TEST-001` | positiva | El cambio viene acompañado de tests |
| `REF-TYPES-001` | positiva | Elimina `any` o supresiones de errores de tipo |
| `CORR-FIX-001` | positiva | Corrige un problema que existía antes del cambio |

`TS-DIAG-001` usa el `tsconfig.json` del proyecto. `LINT-001` ejecuta el ESLint del
proyecto con su configuración, igual que `npm run lint`; en un repositorio en el que
no confías, usa `--no-eslint`.

## Configuración (opcional)

CodeChess funciona sin configuración. Para crear `codechess.config.json` en la raíz
del repositorio con todas las opciones y sus valores por defecto:

```bash
npx @fadacode/codechess-analyzer init      # no sobrescribe un archivo existente; --force para reemplazarlo
```

El archivo trae `$schema`, así que tu editor autocompleta y explica cada opción. Un
ejemplo con solo lo que cambia:

```json
{
  "$schema": "https://unpkg.com/@fadacode/codechess-analyzer/schema/config.json",
  "mode": "balanced",
  "exclude": ["**/node_modules/**", "**/dist/**", "legacy/**"],
  "rules": {
    "PERF-AWAIT-001": "off",
    "DEBUG-001": { "severity": "medium" }
  }
}
```

| Clave | Por defecto | Para qué |
|---|---|---|
| `mode` | `advisory` | `advisory` solo informa; `balanced` bloquea graves errores confirmados |
| `include` | `["**/*"]` | Qué archivos se analizan |
| `exclude` | `node_modules`, `dist`, `build`, `coverage`, `vendor`, snapshots, `*.min.js`, `*.generated.*` | Qué archivos se ignoran. **Reemplaza** la lista por defecto: si la defines, incluye lo que quieras conservar |
| `rules` | — | `"off"` para desactivar una regla, o `{ "severity", "blocking" }` |
| `ai.enabled` | `false` | Solo informativo: la IA se activa con `--ai` o `CODECHESS_AI=1`, nunca desde la configuración del repositorio |
| `ai.provider` | `ollama` | Proveedor para `--ai` (por ahora solo `ollama`; tu agente de código no necesita proveedor) |
| `ai.model` | según la memoria del equipo | Modelo de Ollama a usar |
| `ai.maxInputTokens` | `30000` | Presupuesto de entrada por commit (máximo 200 000) |
| `ai.exclude` | `[]` | Rutas que nunca se envían a la IA (se suman a las sensibles) |
| `ai.ollama.host` | `http://127.0.0.1:11434` | Solo un host local, sin ruta; uno remoto se define con `OLLAMA_HOST` |
| `ai.ollama.numCtx` | `16384` | Ventana de contexto que se pide a Ollama |
| `ai.ollama.batchSize` | `5` | Jugadas por petición a Ollama (1–40). Lotes chicos responden antes y fallan menos; los que fallan se reintentan |
| `ai.ollama.timeoutMinutes` | `10` | Tiempo máximo por petición a Ollama (cada lote), de 1 a 60. Aparte, si el modelo tarda más de 5 minutos en empezar a responder, la conexión se corta |
| `report.format` | `pretty` | Formato por defecto: `pretty`, `json` o `html` |
| `report.language` | `es` | Idioma del reporte (por ahora solo español) |
| `limits.maxMovesPerGame` | `50` | Máximo de movimientos (commits) por partida |
| `limits.maxPliesPerMove` | `40` | Máximo de jugadas por movimiento |
| `limits.maxChangedLinesPerMove` | `1500` | Máximo de líneas cambiadas por movimiento |

Para aceptar un hallazgo concreto, deja constancia del motivo:

```ts
// codechess-ignore-next-line ROB-CATCH-001: el error ya se registra en el middleware
try { await sync(); } catch {}
```

## Documentación

- [Guía de uso](https://github.com/FadaCodes/codechess-analyzer/blob/main/docs/GUIA_DE_USO.md):
  instalación, revisiones sin IA, estimación de tokens, tu agente de código y Ollama,
  paso a paso.
- [Desarrollo](https://github.com/FadaCodes/codechess-analyzer/blob/main/docs/DESARROLLO.md):
  compilar desde el código, tests y corpus.
- [Guía de diseño](https://github.com/FadaCodes/codechess-analyzer/blob/main/docs/GUIA_DE_DISENO.md):
  colores, tipografía y animaciones del reporte (comunes con la landing).
- [Decisiones de diseño](https://github.com/FadaCodes/codechess-analyzer/blob/main/docs/fase-0/README.md).
- [Cómo contribuir](https://github.com/FadaCodes/codechess-analyzer/blob/main/CONTRIBUTING.md)
  y [cómo reportar una vulnerabilidad](https://github.com/FadaCodes/codechess-analyzer/blob/main/SECURITY.md).

## Uso como biblioteca

El paquete también exporta su API (`import { analyzeGame } from "@fadacode/codechess-analyzer"`, solo
ESM). Es **experimental**: mientras CodeChess sea `0.x` puede cambiar en cualquier
versión menor sin aviso previo. Para integraciones estables, usa la CLI con
`--format json` y su [schema](https://unpkg.com/@fadacode/codechess-analyzer/schema/game.json).

## Licencia

[Apache-2.0](https://github.com/FadaCodes/codechess-analyzer/blob/main/LICENSE). El corpus de evaluación (`corpus/candidates/`, solo en el
repositorio, no en el paquete npm) incluye código del proyecto
[Hono](https://github.com/honojs/hono) bajo licencia MIT; ver
[`corpus/licenses/`](https://github.com/FadaCodes/codechess-analyzer/tree/main/corpus/licenses).
