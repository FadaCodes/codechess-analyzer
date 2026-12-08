# ADR-004 — Configuración, privacidad y licencia

- **Estado:** Aceptada; §1 (ejemplo de `ai`) y §3 modificados por [ADR-011](../decisiones/ADR-011-retiro-api-de-pago.md)
- **Fecha:** 2026-11-18

## 1. Archivo de configuración

**Decisión:** `codechess.config.json` en la raíz del repo, con `$schema` para
autocompletado en editores. Se valida con Zod y se publica el JSON Schema generado.
Si no existe, rigen los valores por defecto (cero configuración).

```json
{
  "$schema": "https://unpkg.com/@fadacode/codechess-analyzer/schema/config.json",
  "mode": "advisory",
  "include": ["src/**/*.{ts,tsx,js,jsx,mjs,cjs}"],
  "exclude": ["**/dist/**", "**/*.generated.*", "**/__snapshots__/**"],
  "rules": {
    "PERF-AWAIT-001": "off",
    "DEBUG-001": { "severity": "medium" },
    "SEC-SECRET-001": { "blocking": true }
  },
  "ai": {
    "enabled": false,
    "provider": "ollama",
    "maxInputTokens": 30000,
    "exclude": ["**/secrets/**", "**/*.pem", ".env*"]
  },
  "report": {
    "format": "pretty",
    "language": "es"
  },
  "limits": {
    "maxMovesPerGame": 50,
    "maxPliesPerMove": 40,
    "maxChangedLinesPerMove": 1500
  }
}
```

**Valores por defecto (implementación de la fase 1):** `include: ["**/*"]` (el
analizador ya filtra por extensión TS/JS) y un `exclude` con `node_modules`, `dist`,
`build`, `coverage`, `vendor`, `__snapshots__`, `*.min.js` y `*.generated.*`. El
bloque anterior es un ejemplo, no los valores por defecto. Los flags de la CLI
(`--mode`, `--format`) tienen prioridad sobre el archivo. Los JSON Schema se generan
en el build (`schema/config.json` y `schema/game.json`) y se publican con el paquete.

¿Por qué JSON y no `.ts`/`.js`? Porque no ejecuta código de terceros al cargar la
configuración, es fácil de leer desde la extensión VSCode y desde CI, y el `$schema`
da autocompletado sin dependencias.

## 2. Supresión de hallazgos

- Comentario en línea, con razón obligatoria:
  `// codechess-ignore-next-line ROB-CATCH-001: el error se registra en el middleware`
- También `// codechess-ignore-line REGLA: motivo` al final de la línea, y varias
  reglas separadas por comas. Una supresión **sin motivo no tiene efecto** y genera
  un aviso. Las supresiones aparecen en el reporte (`--verbose` muestra los motivos)
  y en el JSON (`moves[].suppressions`), para que nada se oculte en silencio.
  Un problema suprimido sigue existiendo: no cuenta como corrección (`CORR-FIX-001`).
- **Adelantado a la fase 1:** las supresiones inline estaban previstas para la v0.2
  (RF-11). Se adelantaron porque, al probar CodeChess con su propio código, los
  fixtures de los tests (claves de ejemplo) aparecían como grave error, y la
  alternativa era debilitar `SEC-SECRET-001`.
- Archivo de línea base `.codechess-baseline.json`, generado con
  `codechess baseline`, para adoptar la herramienta en repos existentes sin
  arrastrar hallazgos históricos. **Sigue previsto para la v0.2.**

## 3. Privacidad e IA

> **Actualizado** por [ADR-008](../decisiones/ADR-008-evaluacion-con-ia.md),
> [ADR-009](../decisiones/ADR-009-ia-sin-costo.md) y la preparación de la 0.1.0:
> - hay dos vías de IA: el agente de código del usuario (skill) y Ollama local; la API
>   de Anthropic se retiró ([ADR-011](../decisiones/ADR-011-retiro-api-de-pago.md));
> - `ai.enabled` en el archivo **ya no basta** para enviar código: el archivo viaja con
>   el repositorio, así que la IA la activa quien ejecuta (`--ai`, la skill o
>   `CODECHESS_AI=1`);
> - la configuración solo puede apuntar a un Ollama local; uno remoto se elige con
>   `OLLAMA_HOST`.
>
> El texto original se conserva abajo como registro de la decisión.

- La IA está **desactivada por defecto**. Para activarla hacen falta
  `ai.enabled: true` **y** la variable de entorno `ANTHROPIC_API_KEY`. La clave
  nunca va en el archivo de configuración.
- Antes de enviar contexto, se redactan los secretos detectados por
  `SEC-SECRET-*` y se excluyen las rutas de `ai.exclude`.
- `codechess review --ai --dry-run` muestra exactamente qué se enviaría, junto con la
  estimación de tokens y de costo.
- La interfaz de proveedor queda abierta (`AiProvider`) para añadir después
  modelos locales (p. ej. Ollama). El MVP solo implementa Anthropic.

## 4. Licencia

**Decisión:** Apache License 2.0 (archivo `LICENSE` en la raíz).

- Igual de permisiva que MIT para quien la use, por lo que no frena la adopción.
- Incluye una concesión explícita de patentes, que protege al proyecto y a quien
  contribuya.
- Dependencias previstas (TypeScript Apache-2.0, ESLint MIT, Zod MIT, Vitest MIT,
  SDK de Anthropic Apache-2.0) son compatibles.

## 5. Nombre

- `codechess` y `@codechess/*` estaban **libres en npm** al 2026-11-18.
- Se publica como `codechess`, sin scope; no se creó la organización `@codechess`.
  Pendiente: revisar las marcas registradas.
