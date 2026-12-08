# ADR-005 — Criterios de aceptación del MVP (v0.1.0)

- **Estado:** Aceptada; modificada por [ADR-011](../decisiones/ADR-011-retiro-api-de-pago.md):
  al retirarse la API de pago, P2 y P3 (latencia y costo con Haiku 5.5 por API) ya no
  aplican y `--dry-run` (F8) estima tokens, no costo
- **Fecha:** 2026-11-18
- **Reemplaza:** PRD v0.1 §18 (criterios cualitativos)

El MVP es la suma de la fase 1 (motor determinista + CLI) y la fase 2 (IA +
mejor jugada). Se publica como `v0.1.0` solo si cumple **todos** estos criterios.

## Funcionales

| # | Criterio | Cómo se verifica |
|---|---|---|
| F1 | `npx @fadacode/codechess-analyzer review --staged` funciona en un repo TS sin configuración | Test E2E sobre repo de ejemplo en `examples/` |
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
