# Cambios

Todos los cambios notables de CodeChess. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y el proyecto usa
[versionado semántico](https://semver.org/lang/es/). Mientras sea `0.x`, una versión
menor puede incluir cambios incompatibles; se indican siempre aquí.

## [Sin publicar]

## [0.2.0]

### Cambiado (incompatible)

- El comando instalado pasa a llamarse `codechess-analyzer`, igual que el paquete
  `@fadacode/codechess-analyzer`. Si lo instalaste como dependencia o de forma global,
  usa `codechess-analyzer` en lugar de `codechess`. Con npx no cambia nada:
  `npx @fadacode/codechess-analyzer review`.
- La skill `codechess-review` usa `npx --no-install codechess-analyzer`. Después de
  actualizar, reinstálala con `npx @fadacode/codechess-analyzer skill install --force`.

## [0.1.0]

Primera versión pública.

### Añadido

- `codechess review`: revisa cambios en stage, un commit o un rango y clasifica cada
  movimiento y jugada (Excelente, Bueno, Neutro, Dudoso, Error, Grave error), con
  precisión, momentos clave y veredicto.
- Formatos `pretty`, `json` (con [schema](schema/game.json)) y `html`: reporte
  autocontenido y animado, sin peticiones a la red, con tema oscuro por defecto y
  claro opcional. Su diseño sigue la [guía de diseño](docs/GUIA_DE_DISENO.md).
- Reglas deterministas de seguridad, robustez, rendimiento, tipos y tests, más
  integración con el TypeScript y el ESLint del proyecto.
- Modos `advisory` (por defecto) y `balanced` (bloquea graves errores confirmados).
- Supresiones con motivo obligatorio: `codechess-ignore-next-line <regla>: <motivo>`.
- Evaluación con IA opcional y la mejor jugada:
  - con tu agente de código mediante la skill `codechess-review`
    (`codechess skill install`), sin API key;
  - con un modelo local de Ollama (`--ai`).
  Ninguno de los dos tiene costo para CodeChess: no se llama a APIs de pago.
- `codechess ai doctor`: qué opciones de IA tiene tu equipo.
- Ayuda de la CLI y errores de validación en español.
- API de biblioteca (`import … from "@fadacode/codechess-analyzer"`), experimental mientras sea `0.x`.
- `--ai --dry-run` y `--show-prompt`: qué se enviaría y cuántos tokens ocupa, sin
  enviar nada.

### Seguridad

- Los secretos se redactan antes de enviar código a la IA, y los archivos sensibles
  (`.env*`, claves, `.npmrc`…) nunca se envían.
- La configuración del repositorio no puede activar la IA ni elegir un servidor
  remoto.
- El contenido del repositorio se trata como dato, no como instrucciones, tanto en el
  prompt como en la skill.
- Solo se usa la configuración de ESLint del propio repositorio, no una de una
  carpeta superior.
- Los reportes (terminal, JSON y HTML) y la evidencia de los hallazgos redactan los
  secretos reconocidos, igual que lo que se envía a la IA.
- CodeChess no escribe a través de enlaces simbólicos dentro de `.codechess/`,
  incluido su `.gitignore`.
- La skill no ejecuta nada según el contenido del repositorio y recomienda
  `--no-eslint` para cambios de terceros.
- `ai.ollama.host` en la configuración solo acepta protocolo, host y puerto locales;
  `ai.maxInputTokens` tiene un máximo de 200 000; la respuesta de Ollama y el archivo
  de `--ai-import` tienen un tamaño máximo.
- El texto que viene del repositorio o de la configuración se limpia de secuencias
  de control antes de mostrarse en la terminal.

[Sin publicar]: https://github.com/FadaCodes/codechess-analyzer/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/FadaCodes/codechess-analyzer/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/FadaCodes/codechess-analyzer/releases/tag/v0.1.0
