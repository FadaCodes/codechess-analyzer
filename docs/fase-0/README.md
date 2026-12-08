# Fase 0 — Definición

Decisiones que cierran las preguntas abiertas de la propuesta inicial del proyecto
(PRD v0.1) antes de escribir código. Ese documento es interno y no se publica: las
ADR citan sus secciones solo como referencia histórica y se entienden por sí solas.

| ADR | Tema | Pregunta abierta del PRD que resuelve |
|---|---|---|
| [ADR-001](ADR-001-modelo-de-movimiento.md) | Qué es un movimiento, una jugada y una partida | Granularidad del análisis |
| [ADR-002](ADR-002-sistema-de-evaluacion.md) | Clasificaciones, naturalezas, escalas, mejor jugada y bloqueo | Umbrales de severidad y confianza; Profilaxis como naturaleza |
| [ADR-003](ADR-003-reglas-iniciales.md) | Catálogo de las 14 reglas iniciales | Conjunto inicial de reglas |
| [ADR-004](ADR-004-configuracion-y-licencia.md) | Configuración, supresión, privacidad, licencia y nombre | Formato de configuración; licencia; proveedor de IA y privacidad; nombre |
| [ADR-005](ADR-005-criterios-de-aceptacion-mvp.md) | Criterios medibles del MVP | Criterios de aceptación |

Corpus de evaluación: [../../corpus/README.md](../../corpus/README.md)

## Pendiente para cerrar la fase 0

- [ ] Revisar las etiquetas de los 11 casos semilla y marcar `reviewed: true`.
- [ ] Etiquetar los 35 casos reales candidatos de Hono (`corpus/candidates/`).
- [ ] Publicar `codechess` en npm (el paquete es sin scope; ver [RELEASING.md](../../RELEASING.md)).
- [x] Crear el repositorio en GitHub (`FadaCodes/codechess-analyzer`).
