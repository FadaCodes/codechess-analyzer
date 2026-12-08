# ADR-003 — Catálogo inicial de reglas deterministas

- **Estado:** Aceptada
- **Fecha:** 2026-11-18

## Criterios para que una regla entre al MVP

1. Opera **solo sobre líneas cambiadas** (o sobre la jugada que las contiene).
2. Precisión esperada ≥ 90 % (se verifica contra el corpus). Las reglas que no
   alcancen el umbral bajan su confianza o se desactivan por defecto.
3. No duplica una regla de ESLint que el usuario ya tenga activa; en ese caso,
   CodeChess reutiliza el resultado de ESLint en vez de recalcularlo.
4. Tiene ejemplos positivos y negativos en el corpus.

## Reglas negativas

| ID | Detecta | Severidad | Confianza | Bloqueable | Método |
|---|---|---|---|---|---|
| `SEC-SECRET-001` | Credencial añadida con formato conocido (AWS `AKIA…`, GitHub `ghp_…`, Anthropic `sk-ant-…`, cabecera `-----BEGIN … PRIVATE KEY-----`) | critical | 0.95 | Sí | Regex sobre líneas añadidas |
| `SEC-SECRET-002` | Literal de alta entropía asignado a `password`, `secret`, `token`, `apiKey` | high | 0.6 | No | Regex + entropía de Shannon ≥ 3.5 |
| `TS-DIAG-001` | Nuevo error de compilación TypeScript en líneas cambiadas | high | 0.95 | No (fase 3) | TS Compiler API, programa incremental |
| `LINT-001` | Error de ESLint (config del usuario) en líneas cambiadas | medium (error) / low (warn) | 0.9 | No | API de ESLint |
| `ROB-FLOAT-001` | Promesa flotante: llamada que devuelve `Promise` sin `await`, `return`, `void` ni `.catch` | medium | 0.85 | No | TypeChecker |
| `ROB-CATCH-001` | `catch` vacío o que solo hace `console.log` sin relanzar | medium | 0.85 | No | AST |
| `PERF-AWAIT-001` | `await` dentro de un bucle (`for`, `for…of`, `while`) | low | 0.6 | No | AST (será mayormente "Dudoso" si la IA no lo descarta) |
| `TYPE-ANY-001` | `any` explícito, `as any`, `@ts-ignore` o `@ts-expect-error` sin descripción, añadidos | low | 0.95 | No | AST + comentarios |
| `DEBUG-001` | `console.log` o `debugger` añadidos fuera de archivos de test/scripts | low | 0.9 | No | AST |
| `TEST-ONLY-001` | `.only(` añadido en un test (desactiva el resto en CI) | high | 0.95 | No | AST en archivos de test |

## Reglas positivas (señales de naturaleza o calidad)

| ID | Detecta | Efecto | Confianza |
|---|---|---|---|
| `PROPH-GUARD-001` | Cláusula de guarda añadida al inicio de una función exportada que valida un parámetro y lanza, o retorna sin valor (`return;`, `null`, `undefined`, `false`) | naturaleza `prophylactic`; candidato a `good` | 0.7 |
| `PROPH-TEST-001` | Movimiento que modifica código fuente **y** un test que importa **ese símbolo** (import con nombre, o `ns.símbolo` con `import * as ns`) | naturaleza `prophylactic`; `good` si no hay negativos | 0.8 |
| `REF-TYPES-001` | Elimina `any` / `@ts-ignore` sin introducir errores nuevos | naturaleza `refactoring`; `good` | 0.85 |
| `CORR-FIX-001` | Elimina un hallazgo negativo que existía en la versión anterior de la jugada | naturaleza `corrective` | 0.8 |

> Ajustes del 2026-11-18 (fase 1), tras revisar el propio repositorio con CodeChess:
> `PROPH-GUARD-001` contaba como guarda un `return valor` por defecto, y `PROPH-TEST-001`
> acreditaba todos los símbolos de un archivo aunque el test usara solo algunos.
> Ambos casos inflaban los elogios.

## Notas de implementación (fase 1, 2026-11-18)

- **`TS-DIAG-001`** solo corre si hay un `tsconfig.json` en la raíz del repositorio. Sin
  él, CodeChess tendría que inventar opciones de compilación (por ejemplo `strict`) y
  reportaría errores que el proyecto no tiene. Se ignoran los errores que dependen del
  entorno y no del cambio: módulos o tipos sin instalar (TS2307, TS2792, TS7016,
  TS2688, TS2580, TS2591). Usa `typescript@6` (ADR-006).
- **`LINT-001`** usa el ESLint **instalado en el proyecto** (≥ 9, flat config) con su
  propia configuración. Sin ESLint o sin configuración se omite, y el reporte lo
  indica en la línea "Integraciones". Un error de ESLint se registra como `medium` y
  un warning como `low`. Si una regla de ESLint cubre lo mismo que una regla propia
  activa, el hallazgo de ESLint se omite: `no-console`/`no-debugger` → `DEBUG-001`,
  `no-empty` → `ROB-CATCH-001`, `no-await-in-loop` → `PERF-AWAIT-001`,
  `@typescript-eslint/no-explicit-any` y `ban-ts-comment` → `TYPE-ANY-001`,
  `@typescript-eslint/no-floating-promises` → `ROB-FLOAT-001`, y las reglas de tests
  enfocados → `TEST-ONLY-001`. La lista completa está en `src/rules/integrations.ts`.
- **`TYPE-ANY-001`** analiza solo comentarios reales (obtenidos del AST), no texto
  dentro de strings: probar CodeChess con su propio código mostró ese falso positivo.

## Validación en código real (Hono, 2026-11-19)

Revisión de los últimos 50 commits de [Hono](https://github.com/honojs/hono): 433
archivos TS/JS, `tsconfig` de tipo solución, sin dependencias instaladas.

| | Antes de los ajustes | Después |
|---|---|---|
| Hallazgos negativos | 715 | 2 (ambos correctos: `as any` en tests) |
| Movimientos calificados "Error" | 44 de 50 | 0 |
| Precisión de la partida | 89 % | 99,9 % |

Ajustes que salieron de esa revisión:

- **`TS-DIAG-001` resuelve el tsconfig de cada archivo**: busca hacia la raíz y sigue
  las `references` de los tsconfig de tipo solución (`files: []`). Además exige
  dependencias instaladas (`node_modules`); sin ellas, los 692 errores eran del
  entorno (tipos de vitest ausentes, JSX sin configurar), no del código. El reporte
  indica el motivo en "Integraciones".
- **`ROB-CATCH-001`** reporta `.catch(() => {})` solo si el resultado se descarta.
  `queue = result.catch(() => {})` mientras se devuelve `result` es un patrón
  intencional (mantener viva una cola sin perder el error).
- **`ROB-FLOAT-001`**: sin tipos, la heurística por nombre solo aplica a funciones
  **importadas**. Se quitó `dispatch` de los verbos (en Redux/React es síncrona).
- **`PERF-AWAIT-001`** no aplica a tests (recorrer casos en secuencia es idiomático)
  y reporta una sola vez por línea.

La regla general: un hallazgo dudoso cuesta más confianza que uno que no se detecta.

## Explícitamente fuera del MVP

- Detección de duplicación (necesita índice del proyecto).
- Complejidad ciclomática: es ruidosa y ESLint ya la ofrece.
- Inyección SQL/XSS: se delega a Semgrep como proveedor opcional futuro.

## Formato de cada regla en el código (fase 1)

```ts
interface RuleDefinition {
  id: string;                 // "ROB-CATCH-001"
  kind: "negative" | "positive";
  severity: Severity;
  confidence: number;         // calibrada con el corpus
  blocking: boolean;          // elegible para bloquear en balanced
  natures?: MoveNature[];
  docsUrl: string;            // explicación + ejemplos
  check(ctx: RuleContext): AnalysisFinding[];
}
```
