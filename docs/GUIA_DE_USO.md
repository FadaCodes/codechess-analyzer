# Guía de uso

Todo lo que necesitas para usar CodeChess en tus proyectos:
- revisiones sin IA;
- estimación de tokens sin enviar nada;
- IA sin costo con tu agente de código (Claude Code, Codex, Kiro, Copilot…) o con un modelo local.

> ¿Quieres contribuir a CodeChess o probar una versión sin publicar? Mira
> [DESARROLLO.md](DESARROLLO.md).

## 1. Instalación

Requisitos: Node ≥ 22.12 y un repositorio git con código TypeScript o JavaScript.

```bash
npx @fadacode/codechess-analyzer review                 # sin instalar nada (npx lo descarga)
npm install --save-dev @fadacode/codechess-analyzer     # o como dependencia del proyecto (recomendado para equipos y CI)
npm install --global @fadacode/codechess-analyzer       # o globalmente: el comando queda como `codechess-analyzer`
```

En esta guía se usa `npx @fadacode/codechess-analyzer …`, que funciona en los tres casos.

CodeChess guarda los reportes y los archivos de intercambio con la IA en
`.codechess/`, y crea ahí un `.gitignore` para que no se suban a git: contienen
código de tu repositorio.

`review` ejecuta el ESLint de tu proyecto con su configuración (`eslint.config.*`),
igual que lo haría `npm run lint`. En un repositorio en el que no confías, usa
`--no-eslint`.

CodeChess funciona sin configuración. Para crear `codechess.config.json` en la raíz
del repositorio con todas las opciones y sus valores por defecto:

```bash
npx @fadacode/codechess-analyzer init            # no sobrescribe; --force para reemplazarlo
```

Tu editor explica cada opción al pasar el cursor (el archivo trae `$schema`), y la
tabla completa está en el README («Configuración»).

Para ver qué opciones de IA tienes en tu equipo:

```bash
npx @fadacode/codechess-analyzer ai doctor
```

## 2. Revisiones sin IA (gratis, sin red)

```bash
npx @fadacode/codechess-analyzer review                     # cambios en stage
npx @fadacode/codechess-analyzer review HEAD                # último commit
npx @fadacode/codechess-analyzer review main..HEAD          # toda la rama
npx @fadacode/codechess-analyzer review main..HEAD --format html --open   # reporte animado en el navegador
npx @fadacode/codechess-analyzer review --mode balanced     # bloquea graves errores confirmados (código de salida 1)
npx @fadacode/codechess-analyzer review --format json       # salida estructurada
```

**El reporte HTML** tiene tres cuadros por jugada:
- **Antes:** el código anterior.
- **Jugado:** lo que cambió, en rojo y verde.
- **Sugerido:** la mejor jugada. El código se reacomoda como piezas de ajedrez: las
  palabras que se conservan viajan a su nueva casilla, las que sobran salen como
  piezas capturadas y las nuevas se colocan, con sonido de piezas (🔊/🔇 en la
  cabecera).

  Sin IA, "Sugerido" solo está disponible cuando una regla propone un arreglo
  automático (quitar `.only`, borrar un `console.log`, agregar un `await`). Con IA
  (secciones 4–6), aparece en cada jugada para la que la IA propuso código. Si está
  deshabilitado, pasa el cursor por encima para ver el motivo.

- Si tu proyecto tiene `tsconfig.json` y las dependencias instaladas, también se
  reportan los errores de TypeScript en las líneas cambiadas.
- Si tiene ESLint configurado, se suman sus hallazgos.
- La línea "Integraciones" del reporte dice cuáles se usaron y, si no, por qué.

**En CI, con PRs de otras personas.** CodeChess lee `codechess.config.json` del
código que revisa, así que un PR también puede cambiar esa configuración: desactivar
reglas, excluir archivos o cambiar `mode`. Para que la política no dependa del PR:
- pasa el modo por la línea de comandos (`--mode balanced`), que gana sobre la
  configuración;
- revisa los cambios a `codechess.config.json` como revisas los del workflow de CI;
- agrega `--no-eslint` si el PR puede venir de un fork: el ESLint del proyecto
  ejecuta su configuración, que es código del PR.

## 3. Estimar tokens sin enviar nada

`--dry-run` arma exactamente lo que se enviaría a la IA, pero **no se conecta a
ningún modelo**.

```bash
npx @fadacode/codechess-analyzer review HEAD --ai --dry-run                # jugadas a enviar, secretos redactados y tokens estimados
npx @fadacode/codechess-analyzer review HEAD --ai --dry-run --show-prompt  # además, el texto completo que leería el modelo
```

- Es una aproximación (~3,5 caracteres por token) para saber si el commit entra en la
  ventana de contexto del modelo local.
- Ninguno de los modos de IA tiene costo para CodeChess.

## 4. IA con tu agente de código — sin API key

Si ya usas un agente de código (Claude Code, Codex, Kiro, GitHub Copilot, Cursor…),
él puede hacer la evaluación con IA. CodeChess no llama a ningún modelo ni toca
credenciales: le pasa la solicitud a tu agente en un archivo y lee su respuesta de
otro.

**Instalar la skill en tu proyecto (una vez por repo):**

```bash
npx @fadacode/codechess-analyzer skill install
```

La skill `codechess-review` es genérica: usa el formato abierto
[Agent Skills](https://agentskills.io) (una carpeta con `SKILL.md`). El comando:

1. **Detecta** qué agentes usas en el repo por sus carpetas (`.claude/`, `.agents/`,
   `AGENTS.md`, `.kiro/`, `.github/copilot-instructions.md`, `.cursor/`…).
2. **Te muestra el plan**: en qué carpeta quedaría la skill para cada uno.
3. **Pregunta antes de escribir nada.** Si no detecta ningún agente, te lo dice y te
   pregunta cuál usas.

| Agente | Dónde queda | Cómo se usa |
|---|---|---|
| Claude Code | `.claude/skills/codechess-review/` | `/codechess-review` (probado de punta a punta) |
| Codex y agentes del estándar | `.agents/skills/codechess-review/` | «revisa mis cambios con CodeChess» o desde su lista de skills |
| Kiro | `.kiro/skills/codechess-review/` | `/codechess-review` |
| GitHub Copilot | `.github/skills/codechess-review/` (solo por proyecto) | «revisa mis cambios con CodeChess» en modo agente |
| Otro (Cursor, Gemini CLI, Windsurf…) | `.agents/skills/codechess-review/` | Ver abajo |

Con Claude Code el flujo está probado de punta a punta. Codex, Kiro y Copilot leen
el mismo formato estándar de skills, pero ese flujo todavía no se probó en cada uno:
si algo no funciona, abre un issue.

**Si tu agente usa otro formato:** la skill queda en la carpeta neutra
`.agents/skills/` y CodeChess te da una frase para pegar en tu agente, una sola vez:

> Lee .agents/skills/codechess-review/SKILL.md y créala como skill o comando nativo
> tuyo, siguiendo su sección 0.

La sección 0 de la skill le explica cómo crear su propia versión (comando, regla,
steering…) sin cambiar los pasos.

**Opciones:**
- Inclúyela en git: así cualquier persona del equipo que clone el repo la tiene.
- `--global`: para todos tus repos, en tu carpeta personal (`~/.claude/skills/`,
  `~/.agents/skills/`, `~/.kiro/skills/`). Copilot no tiene carpeta global.
- `--agent <agente>`: elige tú en lugar de detectar (`claude`, `codex`, `kiro`,
  `copilot`, `otro`; repetible o separado por comas).
- `--yes`: acepta el plan sin preguntar. Sin una terminal interactiva (CI, o cuando
  lo ejecuta un agente), CodeChess no decide solo: te pide `--agent` y/o `--yes`.

**Usarla:** en el chat de tu agente, dentro de tu repo, pídele «revisa mis cambios
con CodeChess» o invoca la skill:

```
/codechess-review                # cambios en stage (si no hay, HEAD)
/codechess-review HEAD~3..HEAD   # un rango de commits
```

Tu agente:
1. pide a CodeChess el análisis (`--ai-export`, sin red);
2. evalúa cada jugada;
3. aplica la respuesta (`--ai-import`);
4. abre el reporte HTML con la **mejor jugada**;
5. te resume los momentos clave.

Te pedirá aprobar los comandos que ejecuta. Si el agente ya estaba abierto cuando
instalaste la skill, inicia una conversación nueva.

**Si usas Claude Code:** no tengas `ANTHROPIC_API_KEY` definida en tu shell (por
ejemplo, en `~/.zshrc` o `~/.bashrc`, o en las variables de entorno de Windows).
CodeChess no la usa, pero Claude Code sí: te cobraría el uso por API en lugar de usar
tu plan. `ai doctor` te avisa si la detecta.

**Sin la skill, paso a paso (con cualquier agente):**

```bash
npx @fadacode/codechess-analyzer review HEAD --ai-export .codechess/ai/request.json     # no envía nada
# En tu agente: "evalúa .codechess/ai/request.json siguiendo sus instrucciones y escribe .codechess/ai/response.json"
npx @fadacode/codechess-analyzer review HEAD --ai-import .codechess/ai/response.json --format html --open
```

## 5. IA local con Ollama — gratis, el código no sale de tu equipo

Para quien no usa un agente de código, o para automatizar sin depender de uno.

**Instalación (una vez):**
1. Instala Ollama desde https://ollama.com y ábrelo:
   - **Mac:** la app de ollama.com, o `brew install ollama` y `ollama serve`.
   - **Linux:** `curl -fsSL https://ollama.com/install.sh | sh`.
   - **Windows:** el instalador de ollama.com.
2. Descarga el modelo que te recomiende `npx @fadacode/codechess-analyzer ai doctor` según tu memoria:

| Memoria (RAM unificada en Mac con Apple Silicon; VRAM de la GPU en Linux/Windows con NVIDIA) | Modelo | Descarga |
|---|---|---|
| Menos de 16 GB | Local no recomendado: usa tu agente de código | — |
| 16 GB | `qwen2.5-coder:7b` (o `14b` con otras apps cerradas) | ~4,7 GB (~9 GB) |
| 24 GB | `qwen2.5-coder:14b` | ~9 GB |
| 32 GB | `qwen2.5-coder:32b` | ~20 GB |
| 64 GB o más | `qwen2.5-coder:32b` con contexto amplio, o modelos de ~70B | 20–40 GB |

```bash
ollama pull qwen2.5-coder:7b
```

No hace falta configurar nada: `--ai` usa Ollama. Opcionales en `codechess.config.json`
(dentro de `"ai"`):
- `"model": "qwen2.5-coder:14b"`;
- `"ollama": { "numCtx": 16384 }`;
- `"ollama": { "batchSize": 5 }`: jugadas por petición. Lotes chicos responden antes
  y fallan menos;
- `"ollama": { "timeoutMinutes": 10 }`: tiempo máximo por petición (cada lote). Aparte,
  si el modelo tarda más de 5 minutos en empezar a responder, la conexión se corta;
- `"ollama": { "host": "http://127.0.0.1:11500" }`, si tu Ollama local usa otro
  puerto.

Para usar una máquina más potente de tu red, define tú la variable de entorno
`OLLAMA_HOST=http://IP-de-otra-PC:11434`. Por seguridad, `codechess.config.json`
(que viaja con el repositorio) solo puede apuntar a un Ollama de tu propio equipo, y
CodeChess avisa antes de enviar código a otra máquina.

**Usarlo:**

```bash
npx @fadacode/codechess-analyzer review HEAD --ai --dry-run       # qué se enviaría y cuántos tokens ocupa
npx @fadacode/codechess-analyzer review HEAD --ai                 # evaluación con el modelo local (también guarda el HTML)
npx @fadacode/codechess-analyzer review HEAD --ai --open          # además, abre el HTML en el navegador
```

- **Reporte HTML:** con `--ai`, además del reporte en la terminal, CodeChess guarda el
  HTML en `.codechess/reports/` y te dice la ruta. No hace falta repetir la evaluación
  para verlo.

- **Progreso:** mientras espera, la terminal muestra en qué está: preparando el
  análisis, enviando cada lote al modelo, el modelo cargando y leyendo el código,
  generando la evaluación (con los tokens recibidos) y validando la respuesta. Al
  terminar cada commit deja una línea con lo evaluado y el tiempo. En CI, o con la
  salida redirigida, solo aparecen esas líneas finales.
- **Tiempo:** cuenta con 1–2 minutos por commit con un modelo de 7B en una laptop,
  y más con modelos grandes. La primera petición también carga el modelo en memoria.
- **Reintentos:** si el modelo devuelve una respuesta inválida o cortada, CodeChess
  parte el lote en dos y, para una sola jugada, lo intenta otra vez variando la
  generación. Un error del servidor se repite una vez. Lo que siga fallando se
  informa por jugada, y el resto de la revisión se conserva.
- **Si algo falla:** CodeChess te dice la causa concreta: Ollama no está corriendo, el
  host no existe o no responde, el modelo tardó demasiado (prueba uno más chico o un
  `batchSize` menor), Ollama cortó la conexión o qué `ollama pull` ejecutar.
- **Calidad:** los modelos locales chicos son menos precisos que un agente de código con un modelo grande.

## 6. Activar la IA en CI o en un hook

En lugar de `--ai` puedes definir `CODECHESS_AI=1` (por ejemplo, con Ollama en un
runner propio). `"ai": { "enabled": true }` en `codechess.config.json` no envía código
por sí solo: ese archivo viaja con el repositorio y cualquiera puede editarlo, así que
la decisión de enviar código es de quien ejecuta CodeChess.

## 7. Resumen de costos

| Modo | Costo | Necesita |
|---|---|---|
| Sin IA | 0 | Nada |
| `--dry-run` / `--ai-export` | 0 (no hay red) | Nada |
| Tu agente de código (skill `codechess-review`) | Sin API key para CodeChess: consume lo que use tu agente | Un agente + `npx @fadacode/codechess-analyzer skill install` en el proyecto |
| Ollama | 0 | Ollama + un modelo (5–20 GB) |

## 8. Actualizar y desinstalar

```bash
npm install --save-dev @fadacode/codechess-analyzer@latest     # actualizar
npx @fadacode/codechess-analyzer skill install --force         # actualizar la skill después de actualizar CodeChess

npx @fadacode/codechess-analyzer skill uninstall               # te muestra dónde está y pregunta antes de quitar su SKILL.md (agrega --global si la instalaste para todos tus repos)
npm uninstall @fadacode/codechess-analyzer                     # quitar CodeChess del proyecto
rm -rf .codechess                           # borrar reportes y archivos de intercambio
```

En Windows (PowerShell), el último paso es `Remove-Item -Recurse -Force .codechess`.
