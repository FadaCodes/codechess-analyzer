# ADR-008 — Evaluación con IA y "mejor jugada"

- **Estado:** Modificada por [ADR-011](ADR-011-retiro-api-de-pago.md): el modo por API de Anthropic se retiró. Siguen vigentes el contexto, la redacción, la fusión y la clasificación, que usan el agente de código y Ollama.
- **Fecha:** 2026-11-19
- **Desarrolla:** ADR-002 (decisión 4), ADR-004 §3

> **Ampliado por [ADR-009](ADR-009-ia-sin-costo.md) y [ADR-010](ADR-010-agentes-genericos.md):**
> además de la API, la IA puede correr con el agente de código del usuario (Claude
> Code, Codex, Kiro, Copilot…, mediante exportar/importar) o con un modelo local
> (Ollama), sin costo extra. Los tres modos comparten este diseño: contexto,
> redacción, fusión y clasificación.

## Contexto

Las reglas deterministas detectan problemas verificables, pero no pueden juzgar la
intención ni proponer la mejor jugada. En el corpus, los 5 casos que hoy quedan a
±1 nivel (C002, C004, C006, C008 y C009) dependen del contexto: es el hueco que
debe cubrir la IA.

## Decisión

### Activación y credenciales
- Desactivada por defecto. Se activa con `--ai` (por ejecución) o con
  `ai.enabled: true` en `codechess.config.json`.
- Credenciales: las que resuelve el SDK de Anthropic (`ANTHROPIC_API_KEY`,
  `ANTHROPIC_AUTH_TOKEN` o un perfil de `ant auth login`). Nunca en la configuración.
- Sin credenciales, el análisis determinista sigue completo y se avisa. Con `--ai`
  explícito, el código de salida es 2.

### Modelo y parámetros
- **Claude Haiku 5.5** (`claude-haiku-5-5`) por defecto, según el plan aprobado (el
  menor costo por análisis). Configurable: `ai.model`.
- `output_config.effort` explícito (`ai.effort`, por defecto `medium`). Haiku 5.5
  razona siempre en modo adaptativo; el esfuerzo es la palanca de costo.
- Sin `temperature` (Haiku 5.5 la rechaza): el formato se controla con **salida
  estructurada** (`messages.parse` + `zodOutputFormat`) y un schema de Zod
  (`src/ai/schema.ts`), que además se vuelve a validar al recibir la respuesta.
- `max_tokens: 16000`: el razonamiento cuenta para ese límite.

### Una solicitud por movimiento
Cada commit se envía en una sola llamada, con:
- el mensaje del commit;
- los imports de cada archivo;
- el diff numerado de cada jugada;
- los hallazgos deterministas, para que la IA no los repita y pueda agregarles contexto.

Ventajas: el modelo ve el cambio completo y el prompt del sistema se paga una vez y
se lee de la caché en las siguientes.

### Caché del prompt
El prompt del sistema (`src/ai/prompt.ts`) es estable byte a byte: no lleva fechas
ni datos variables. Se marca con `cache_control: ephemeral` y supera el mínimo de
512 tokens. Las llamadas siguientes lo leen de la caché al 10 % del precio de
entrada.

### Qué se envía y qué no
- Se omiten las jugadas triviales (`imports`, `exports`) y las rutas de `ai.exclude`.
  Además, siempre se excluyen `.env*`, `*.pem`, `*.key`, `*.p12`, `secrets/` y
  `credentials*`.
- **Redacción de secretos** antes de enviar, en el diff, los imports y el mensaje:
  claves con formato conocido, bloques PEM y asignaciones a nombres sensibles se
  reemplazan por `[SECRETO REDACTADO]`.
- Presupuesto de tokens (`ai.maxInputTokens`): si se supera, se omiten las jugadas de
  menor interés (menor pérdida, menos hallazgos).
- `--dry-run` muestra jugadas enviadas y omitidas, secretos redactados, tokens y
  costo estimado, **sin enviar nada**. `--show-prompt` imprime el prompt completo.

### Cómo se fusiona (ADR-002)
- **Hallazgos de IA:** `provider: "ai"` y `ruleId` `AI-<CATEGORÍA>`. Su confianza se
  limita a 0.7, **nunca están confirmados** y nunca bloquean. Si una regla
  determinista ya reportó algo en la misma línea, gana la regla.
- **Mejor jugada:** brecha (`none` / `minor` / `significant` / `severe`), descripción y,
  si es breve, código. La pérdida por brecha es `peso × 0.7` (0, 7, 21 y 42):
  - `significant` lleva a Dudoso y `severe` a Error;
  - con brecha `none`, una naturaleza correctiva o profiláctica y una explicación,
    la jugada es **Excelente**;
  - con `none` o `minor`, es **Buena**.
- **Naturaleza:** la de la IA tiene prioridad, salvo en tests, que siguen siendo
  profilácticos.
- **La IA nunca produce Grave error:** solo un hallazgo determinista confirmado puede.

### Errores
| Situación | Comportamiento |
|---|---|
| Sin credenciales o límite de uso agotado | Se avisa y no se intenta con el resto de los movimientos |
| El modelo declina responder (`stop_reason: refusal`) | Se avisa y ese movimiento queda sin evaluación de IA. Haiku 5.5 no tiene un modelo de respaldo automático |
| Respuesta cortada o con formato inválido | Se avisa y se descarta la respuesta |

## Costo medido (estimación, sin caché)

| Escenario | Costo estimado con Haiku 5.5 |
|---|---|
| Un commit de 5 jugadas | ~0,18 centavos de USD |
| Los 11 casos del corpus semilla | ~1,3 centavos de USD |

## Pendiente

1. **Validar contra la API real.** Todo está probado con un cliente simulado
   (formato de la solicitud, errores y fusión), pero no con respuestas reales del
   modelo. Hace falta una API key.
2. **Calibrar con el corpus etiquetado** (`eval-corpus --ai`): umbrales, tope de
   confianza y la regla de "Bueno". Riesgo conocido: con brecha `none`, un cambio
   menor (por ejemplo, el renombrado de C010) quedaría como Bueno y no como Neutro.
3. ~~Mostrar en el cuadro **Sugerido** una animación con el código de la IA.~~
   **Resuelto (19-nov-2026):** la mejor jugada de la IA es la primera sugerencia y se
   anima con el reacomodo de piezas (ADR-007). El prompt pide el símbolo corregido
   completo para que la transición tenga sentido.
