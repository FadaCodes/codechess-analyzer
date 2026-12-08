# ADR-006 — TypeScript 6 como motor de análisis y Node ≥ 22.12

- **Estado:** Aceptada
- **Fecha:** 2026-11-18
- **Modifica:** el stack y la portabilidad previstos en el plan inicial (documento interno)

## Contexto

Al iniciar la fase 1 se verificaron las versiones vigentes en npm:

- `typescript@latest` es la **7.0.2**: el compilador reescrito en Go. Su paquete npm
  solo expone una API marcada como `unstable/*` (AST, cliente sync/async). La API
  de compilador de JavaScript que necesita CodeChess (`createSourceFile`,
  `Program`, `TypeChecker`, diagnósticos) sigue disponible y estable en la línea
  **6.0.x**, la última basada en JavaScript.
- Node 20 llegó al fin de soporte en abril de 2026. `commander@15` exige Node
  ≥ 22.12, y `execa@10`, Node ≥ 22.

## Decisión

1. Usar **`typescript@6.0.3`** como dependencia de ejecución para el análisis
   (AST de jugadas, TypeChecker y diagnósticos de `TS-DIAG-001`).
2. Fijar **`engines.node` en `>=22.12`**. La CI prueba Node 22 y 24.
3. Versiones exactas (sin `^`) en `package.json`, elegidas entre las publicadas
   hace al menos una semana (por ejemplo, Vitest 5.1.0 en lugar de la 5.1.1
   publicada el mismo día).

## Consecuencias

- Los repos de los usuarios pueden usar TypeScript 7: la sintaxis del lenguaje es
  la misma, y CodeChess parsea con su propio TypeScript 6 sin depender del que
  tenga instalado el proyecto.
- Riesgo: si TS 7.x introduce sintaxis nueva, el parser de TS 6 podría no
  reconocerla. Mitigación: el fallback a bloque de ADR-001 y la evaluación de
  migrar a la API de TS 7 (o a tree-sitter, fase 7) cuando sea estable.
- `Map.groupBy` y otras APIs de ES2024 se pueden usar (`target`/`lib` ES2024).
