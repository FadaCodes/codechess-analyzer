# ADR-005 — Criterios de aceptación del MVP (v0.1.0)

- **Estado:** Aceptada
- **Fecha:** 2026-11-18
- **Reemplaza:** PRD v0.1 §18 (criterios cualitativos)

El MVP es la suma de la fase 1 (motor determinista + CLI) y la fase 2 (IA +
mejor jugada). Se publica como `v0.1.0` solo si cumple **todos** estos criterios.

## Funcionales

| # | Criterio | Cómo se verifica |
|---|---|---|
| F1 | `npx codechess review --staged` funciona en un repo TS sin configuración | Test E2E sobre repo de ejemplo en `examples/` |
| F2 | `codechess review main..HEAD` produce un "Game Review" de la rama | Test E2E |
| F3 | Todo hallazgo tiene archivo, rango de líneas, `ruleId` o `provider`, evidencia y explicación | Validación Zod de la salida JSON en tests |
| F4 | `--format json` produce una salida que valida contra el schema publicado | Test de contrato |
| F5 | Funciona sin red y sin API key (la IA se omite con un aviso) | Test con red deshabilitada |
| F6 | Un hallazgo de IA **nunca** bloquea, en ningún modo | Test unitario de la política |
| F7 | Supresión inline con razón obligatoria | Tests unitarios |
| F8 | `--ai --dry-run` muestra el contexto y el costo estimado sin enviar nada | Test con proveedor simulado |

## Calidad del análisis (medida contra el corpus, conjunto de prueba)

| # | Métrica | Umbral |
|---|---|---|
| Q1 | Precisión de reglas negativas (hallazgos correctos / emitidos) | ≥ 90 % |
| Q2 | Recall de `SEC-SECRET-001` en casos con secreto | 100 % |
| Q3 | Clasificación exacta vs. etiqueta humana (con IA) | ≥ 65 % |
| Q4 | Clasificación a ±1 nivel de la etiqueta humana (con IA) | ≥ 90 % |
| Q5 | Naturaleza principal correcta (con IA) | ≥ 75 % |
| Q6 | Ningún caso etiquetado `mistake`/`blunder` clasificado como `good`/`excellent` | 0 casos |

Los casos marcados `ambiguous: true` se excluyen de Q3–Q5.

## Rendimiento y costo

| # | Métrica | Umbral |
|---|---|---|
| P1 | Latencia p95 sin IA (repo de ~500 archivos, ≤ 20 archivos cambiados) | < 3 s (caché caliente). **Medido (2026-11-19):** Hono, 433 archivos, 10 commits de 5–17 archivos TS × 3 corridas: p50 1,02 s · p95 1,56 s ✅ |
| P2 | Latencia p95 con IA (Haiku 5.5), mismo escenario | < 20 s |
| P3 | Costo mediano por movimiento con Haiku 5.5 | ≤ 0,01 USD |
| P4 | Tamaño del paquete instalado (sin dependencias peer) | < 15 MB |

## Ingeniería

- Cobertura de tests del `core` ≥ 80 %.
- CI en GitHub Actions: lint, typecheck, tests, evaluación contra el corpus.
- README con instalación, ejemplo de salida real y explicación de las categorías.

## Estado al preparar la 0.1.0 (2026-12-02)

| # | Estado | Evidencia |
|---|---|---|
| F1, F2, F4 | ✅ | `test/cli.e2e.test.ts`: el binario compilado en un repo temporal sin configuración, con `--staged` y `main..HEAD`; el JSON valida contra `GameSchema` |
| F3 | ✅ | Validación Zod de la salida en `src/core/schema.test.ts` y en los E2E |
| F5 | ✅ parcial | `--ai --dry-run` sin red ni API key en los E2E. No hay un test con la red deshabilitada a nivel de sistema |
| F6 | ✅ | `src/core/evaluate.test.ts`: un hallazgo no confirmado (IA) nunca bloquea |
| F7 | ✅ | Tests de supresiones |
| F8 | ✅ | `--dry-run` con proveedor simulado (`src/ai/ai.test.ts`) |
| Q1 | ⏳ sin medir | No hay conjunto de prueba etiquetado por una persona: 0/11 casos semilla con `reviewed: true` y los 35 candidatos reales sin etiquetar |
| Q2 | ✅ | `SEC-SECRET-001` detecta el caso C005 (100 %) |
| Q3–Q5 | ⏳ sin medir | Requieren corpus revisado y una corrida con IA (`eval-corpus --ai`). Solo reglas: exacta 55 %, ±1 100 %, naturaleza 92 % sobre casos sin revisar |
| Q6 | ✅ | 0 casos (solo reglas) |
| P1 | ✅ | Medido el 2026-11-19 (ver arriba) |
| P2, P3 | ⏳ sin medir | El modo por API no se validó contra la API real; el costo se estima en ~0,2 centavos por commit |
| P4 | ❌ con umbral actual | Instalado con `npx`: ~34 MB, de los que ~24 MB son TypeScript, imprescindible para el análisis. El SDK de Anthropic (~25 MB) pasó a ser una dependencia opcional |
| Ingeniería | ✅ | Cobertura 85 % · CI con lint, typecheck, tests, E2E y corpus · README con salida real y clasificaciones |

### Propuesta de enmienda (pendiente de aprobación)

Publicar la 0.1.0 con:
- **P4** cambiado a «< 40 MB instalado, TypeScript incluido»;
- **Q1, Q3–Q5, P2 y P3** pasados a criterios de la 0.2.0, que requiere revisar el
  corpus y validar el modo por API;
- el README y la guía marcan el modo por API como **experimental**.

Si no se aprueba, la 0.1.0 espera a revisar los 11 casos semilla, etiquetar al menos
30 casos reales y medir Q1–Q5 con IA.
