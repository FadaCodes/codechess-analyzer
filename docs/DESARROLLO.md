# Desarrollo

Para quien contribuye a CodeChess o quiere probar una versión sin publicar.
Si solo quieres usarlo, mira la [guía de uso](GUIA_DE_USO.md).

## Compilar desde el código

Requisitos: Node ≥ 22.18 y git (CodeChess funciona desde Node 22.12, pero las
herramientas de compilación piden 22.18).

```bash
git clone https://github.com/FadaCodes/codechess-analyzer.git
cd codechess-analyzer
npm install
npm run build        # compila a dist/ y genera schema/*.json
npm run dev          # recompila al guardar
```

Dentro del repo, la CLI se ejecuta con `node dist/cli.js` (equivale a
`npx @fadacode/codechess-analyzer` en un proyecto de usuario):

```bash
node dist/cli.js review main..HEAD --format html --open
node dist/cli.js ai doctor
```

## Calidad

```bash
npm test                         # tests unitarios (vitest)
npm run typecheck
npm run lint                     # ESLint con typescript-eslint
npm run coverage
npm run test:e2e                 # el binario compilado en un repo temporal (requiere build)
npm run eval -- --strict         # métricas contra el corpus; falla si empeoran las reglas
node dist/cli.js eval-corpus --dry-run   # tokens de evaluar el corpus con IA, sin enviar nada
node dist/cli.js eval-corpus --ai        # evaluar el corpus con IA (según ai.provider)
```

La CI (`.github/workflows/ci.yml`) ejecuta typecheck, lint, tests, build, las
pruebas E2E y la evaluación del corpus en Node 22 y 24.

Hay un test que impide que los mensajes para el usuario mencionen comandos de
desarrollo (`src/cli/production-messages.test.ts`). En los mensajes de la CLI, los
comandos se sugieren siempre como `npx @fadacode/codechess-analyzer …`.

## Probar la instalación antes de publicar

**Opción A: paquete `.tgz`.** `npm pack` genera el mismo archivo que se subiría a
npm, así que es lo más parecido a una instalación real.

```bash
npm run build
mkdir -p ~/codechess-builds
npm pack --pack-destination ~/codechess-builds        # codechess-<versión>.tgz

cd ~/ruta/a/un-proyecto-de-prueba
git init && npm init -y                               # si es una carpeta nueva
npm install --save-dev ~/codechess-builds/fadacode-codechess-analyzer-*.tgz
npx @fadacode/codechess-analyzer --version
npx @fadacode/codechess-analyzer skill install                           # detecta tus agentes, muestra el plan y pregunta antes de instalar
npx @fadacode/codechess-analyzer review HEAD
```

Revisa que el `.tgz` incluya `dist/`, `schema/`, `skills/codechess-review/SKILL.md`,
`LICENSE` y `README.md`:

```bash
npm pack --dry-run
```

Para probar `skill install --global` sin tocar tus carpetas reales (`~/.claude`,
`~/.agents`, `~/.kiro`), apunta tu carpeta personal a una carpeta temporal. En macOS
y Linux es `HOME`:

```bash
HOME=$(mktemp -d) npx @fadacode/codechess-analyzer skill install --global --agent codex --yes
```

En Windows, `os.homedir()` lee `USERPROFILE`, no `HOME`. En PowerShell el cambio dura
toda la sesión, así que hazlo en una terminal aparte:

```powershell
$env:USERPROFILE = (New-Item -ItemType Directory "$env:TEMP\codechess-home-$(Get-Random)").FullName
npx @fadacode/codechess-analyzer skill install --global --agent codex --yes
```

**Opción B: `npm link`.** Es un enlace en vivo: cada `npm run build` se refleja sin
reinstalar.

```bash
npm link                         # en el repo de CodeChess (registra el comando global `codechess-analyzer`)
cd ~/otro-proyecto && codechess-analyzer review HEAD
npm unlink -g @fadacode/codechess-analyzer  # para quitarlo
```

## La skill genérica (`codechess-review`)

Ver [ADR-010](decisiones/ADR-010-agentes-genericos.md).

- La versión canónica es `skills/codechess-review/SKILL.md` y viaja en el paquete.
  Sigue el formato abierto Agent Skills: frontmatter con solo `name` y
  `description`, sin `$ARGUMENTS` ni otros campos propios de un agente. Un test lo
  exige.
- Su sección 0 le indica a un agente que no la reconoce cómo crear su propia
  versión.
- `src/skill/agents.ts` tiene la tabla de agentes:
  - `AGENTS`: los que leen `SKILL.md` de forma nativa, con sus marcadores y su
    carpeta de skills;
  - `ADAPT_AGENTS`: los reconocidos que deben adaptarla.
  Para sumar un agente, agrégalo ahí con su test en `agents.test.ts`.
- `npx @fadacode/codechess-analyzer skill install` detecta, muestra el plan (`planInstall`, que no
  escribe nada) y pregunta (`src/cli/ask.ts`). Sin TTY nunca decide: exige
  `--agent` y/o `--yes`.
- `.claude/skills/codechess-review/SKILL.md` es una copia para usarla dentro de este
  repo: la skill empaquetada más un bloque `<!-- dev:inicio -->…<!-- dev:fin -->` que
  indica usar `node dist/cli.js`. Un test exige que, sin ese bloque, **sean
  idénticas**. Si editas la skill, cambia `skills/…` y lleva el mismo cambio a la
  copia. La skill empaquetada nunca debe decidir nada según el contenido del repo
  (por ejemplo, el nombre de su `package.json`): un repo ajeno podría imitarlo.

## Corpus de evaluación

- Casos etiquetados: [corpus/README.md](../corpus/README.md).
- Candidatos reales sin etiquetar y cómo generar más: [corpus/candidates/README.md](../corpus/candidates/README.md).

## Publicar

- `prepublishOnly` ejecuta typecheck, lint, tests, build, las pruebas E2E y la
  evaluación estricta del corpus antes de cualquier `npm publish`.
- `.github/workflows/release.yml` publica al subir un tag `vX.Y.Z` (prereleases →
  `next`, estables → `latest`), con trusted publishing (OIDC) y aprobación manual en
  el entorno `npm-release`.
- La configuración de GitHub y npm (entorno, trusted publishing) la hace quien
  mantiene el proyecto.

## Estructura

```text
src/
├── core/        contratos (Zod) y evaluación: pérdida, clasificación, política
├── git/         partidas, diffs y lectura de revisiones
├── plies/       jugadas (hunk → símbolo) y vistas antes/después
├── rules/       reglas deterministas, supresiones e integraciones (TypeScript, ESLint)
├── analysis/    orquestación, motor de reglas, tipos y ESLint
├── ai/          contexto, prompt, proveedores (Ollama, intercambio con el agente), fusión
├── skill/       skill genérica: agentes conocidos, detección e instalación
├── report/      terminal y HTML
├── config/      codechess.config.json
├── eval/        evaluación contra el corpus y extracción de candidatos
└── cli/         comandos
scripts/
└── build-fonts.mjs  genera src/report/html/fonts.ts (fuentes del reporte, ver GUIA_DE_DISENO.md)
fonts/           licencias OFL de las fuentes embebidas en el reporte
```

Las decisiones de diseño están en [docs/fase-0/](fase-0/README.md) y
[docs/decisiones/](decisiones/).
