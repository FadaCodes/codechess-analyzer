# ADR-009 — IA sin costo extra: Claude Code y modelos locales

- **Estado:** Aceptada
- **Fecha:** 2026-11-19
- **Desarrolla:** ADR-008
- **Ampliada por:** [ADR-010](ADR-010-agentes-genericos.md) (la skill sirve a cualquier agente de código, no solo a Claude Code)
- **Modificada por:** [ADR-011](ADR-011-retiro-api-de-pago.md) (el modo por API se retiró; quedan el agente y Ollama)

## Contexto

La evaluación con IA de ADR-008 usa la API de Anthropic, que se paga aparte de
cualquier suscripción: Claude Pro no incluye uso de API. Para que la IA sea útil
para todas las personas, hacen falta vías sin costo extra:
- **quien ya paga una suscripción de Claude** debería poder usarla;
- **quien no tiene suscripción ni presupuesto** también debería tener IA.

Investigación (19-nov-2026):
- **Descartados:**
  - plan gratuito de Gemini: Google usa el contenido enviado para mejorar sus
    productos, inaceptable para código privado;
  - GitHub Models: retirado el 30-jul-2026;
  - créditos de API de Claude Max: es un plan pago.
- **Claude Code con login de suscripción:** está permitido para uso propio y consume
  de los límites del plan. Pero un producto de terceros **no puede** ofrecer el
  login de claude.ai ni manejar esas credenciales (términos de Claude Code).

## Decisión: tres modos

| Modo | Para quién | Costo | Cómo |
|---|---|---|---|
| **Claude Code** | Tiene Pro, Max o Team | Incluido en la suscripción (consume sus límites) | Skill `/codechess-review` |
| **Ollama (local)** | Sin suscripción ni presupuesto | Gratis; el código no sale del equipo | `ai.provider: "ollama"` + `review --ai` |
| **API de Anthropic** | Automatización (CI, hooks) | ~0,2 centavos por commit | `review --ai` (ADR-008) |

### 1. Claude Code: exportar → evaluar → importar
CodeChess **nunca llama a Claude Code ni toca credenciales**. Es Claude Code, que el
usuario ya usa con su suscripción, quien usa CodeChess como herramienta:

1. `review --ai-export <archivo>` escribe la solicitud: prompt del sistema, JSON
   Schema de la respuesta y, por cada movimiento, el mismo mensaje que recibiría la
   API. No hay red.
2. Claude Code evalúa siguiendo ese prompt y escribe la respuesta.
3. `review --ai-import <archivo>` la valida con Zod y la aplica con
   `ImportedProvider`. La fusión y la clasificación son las mismas que con la API.

La skill `codechess-review` automatiza los pasos. Viaja dentro del paquete npm
(`skills/`) y se instala con `npx @fadacode/codechess-analyzer skill install`. **Por defecto se instala en
el proyecto** (`.claude/skills/`): se versiona con el repo y todo el equipo la tiene
al clonarlo. Con `--global` se instala en `~/.claude/skills/`, para todos los repos
del usuario. Así no hace falta clonar el repo de CodeChess
(cambio del 19-nov-2026, al preparar la experiencia de producción).

**Por qué no `claude -p` desde CodeChess:** técnicamente funcionaría, pero haría que
un producto distribuido use el login de claude.ai de sus usuarios, algo que los
términos no permiten. Con la skill, quien maneja Claude Code es el usuario.

### 2. Ollama: modelo local
- `OllamaProvider` usa `POST /api/chat` con `format` = JSON Schema, `stream: false`,
  `temperature: 0` y `num_ctx` explícito (16384 por defecto). La documentación de
  Ollama recomienda incluir también el schema como texto en el prompt.
- El presupuesto de entrada se limita a `numCtx − 4000`, para que la respuesta quepa.
- Errores con solución concreta: Ollama no está corriendo, modelo no descargado,
  respuesta cortada o JSON inválido.

### 3. Recomendación según el equipo (`codechess ai doctor`)

| Memoria (RAM unificada o VRAM) | Modelo sugerido | Descarga |
|---|---|---|
| < 16 GB | Local no recomendado → Claude Code o API | — |
| 16 GB | `qwen2.5-coder:7b` (o `14b` con otras apps cerradas) | ~4,7 GB (~9 GB) |
| 24 GB | `qwen2.5-coder:14b` | ~9 GB |
| 32 GB | `qwen2.5-coder:32b` | ~20 GB |
| 64 GB o más | `qwen2.5-coder:32b` con contexto amplio, o modelos de ~70B | 20–40 GB |

Los nombres son ejemplos verificables en ollama.com/library; la tabla vive en
`src/ai/doctor.ts` (`LOCAL_MODEL_TIERS`) para actualizarla cuando salgan modelos
mejores. En Linux o Windows con GPU NVIDIA, la referencia es la VRAM. Ollama también
puede correr en otra máquina más potente de la red: `ai.ollama.host`.

## Consecuencias

- **El costo se informa según el modo:** "incluido en tu suscripción", "sin costo
  (local)" o USD por la API.
- **Calidad:** los modelos locales de 7–14B son bastantes menos precisos que Claude.
  Hay que medirlo con `eval-corpus --ai` antes de recomendarlos como opción
  principal.
- **Prueba de punta a punta (Claude Code), 19-nov-2026:** exportar → evaluar →
  importar → reporte HTML, con la mejor jugada visible y sin costo de API. Dejó dos
  puntos para calibrar:
  1. una jugada que solo elimina código (la mitad "vieja" de un cambio
     `it` → `it.only`) quedó como "Buena" con brecha menor; las jugadas que solo
     eliminan no deberían recibir elogios;
  2. renombrar la clave de una llamada de nivel superior (`it` → `it.only`) parte el
     mismo test en dos jugadas.
- **Ollama no está probado de punta a punta:** requiere instalarlo. Está cubierto por
  tests con `fetch` simulado.
