# ADR-002 — Sistema de evaluación: clasificaciones, escalas y "mejor jugada"

- **Estado:** Aceptada (umbrales provisionales hasta calibrar con el corpus)
- **Fecha:** 2026-11-18
- **Reemplaza:** PRD v0.1 §4, §8.2 y §11

## Contexto

El PRD define 8 clasificaciones absolutas y 9 naturalezas. Con reglas
deterministas casi no se puede reconocer calidad positiva, y las etiquetas
absolutas tienden a ser arbitrarias (riesgo que el propio PRD señala en §4.2).

## Decisión 1 — Clasificaciones del MVP

| Valor (código) | Etiqueta | Quién puede emitirla en el MVP |
|---|---|---|
| `excellent` | Excelente | Solo IA, con evidencia y brecha `none` |
| `good` | Bueno | IA, o reglas positivas deterministas |
| `neutral` | Neutro | Cualquiera (valor por defecto sin hallazgos) |
| `dubious` | Dudoso | Reglas o IA |
| `mistake` | Error | Reglas o IA |
| `blunder` | Grave error | **Solo reglas deterministas** con hallazgo confirmado |
| `unrated` | Sin evaluación suficiente | Cuando no hay análisis posible (parse error, límite superado) |

`brilliant` y `correct` quedan **reservados** en el tipo, pero no se emiten. Brillante
se habilitará cuando el corpus muestre que se puede distinguir de Excelente de forma
consistente. Correcto se fusiona con Neutro: en la práctica no se diferenciaban.

## Decisión 2 — Naturalezas del MVP

`feature` (Funcionalidad), `corrective` (Correctivo), `refactoring`
(Refactorización), `prophylactic` (Profiláctico).

Las pruebas añadidas cuentan como `prophylactic` (previenen regresiones). El resto de
las naturalezas del PRD (`optimization`, `defensive`, `security`, `testing`,
`maintenance`) quedan reservadas.

Fuentes de naturaleza, en orden de prioridad (revisado el 2026-11-18 en la fase 1,
tras medir contra el corpus):
1. IA (si está activa).
2. Jugada en un archivo de test → `prophylactic`.
3. Prefijo `fix` en el commit → `corrective`: es la intención explícita del autor y
   pesa más que una señal inferida.
4. Reglas positivas (p. ej. `PROPH-GUARD-001`).
5. Resto de prefijos de Conventional Commits: `feat` → feature, `refactor`/`perf`/`style`
   → refactoring, `test` → prophylactic. `feat` describe el commit completo, por lo
   que una regla positiva sobre la jugada concreta tiene prioridad sobre él.
6. Sin señal → `feature` si añade símbolos nuevos, `refactoring` si solo modifica.

## Decisión 3 — Escalas

### Severidad (qué tan grave sería si ocurre)

| Nivel | Peso | Definición operativa |
|---|---|---|
| `info` | 0 | Observación sin riesgo |
| `low` | 10 | Afecta legibilidad o mantenimiento local |
| `medium` | 30 | Puede causar comportamiento incorrecto en casos límite |
| `high` | 60 | Bug probable o regresión en flujo normal |
| `critical` | 100 | Seguridad, pérdida de datos o caída total |

### Confianza (qué tan seguro está el analizador) — rango 0 a 1

- Cada **regla** declara una confianza fija, calibrada con el corpus
  (precisión observada de esa regla).
- La **IA** puede reportar su confianza, pero se **limita a un máximo de 0.7**. Un
  hallazgo de IA nunca cuenta como "confirmado".
- **Confirmado** = proveedor `static` y confianza ≥ 0.9.

### Impacto (alcance de las consecuencias) — rango 0 a 1

| Valor | Criterio determinista |
|---|---|
| 0.2 | Símbolo privado / local al archivo |
| 0.5 | Símbolo exportado usado dentro del paquete |
| 0.8 | API pública (exportado desde el entry point del paquete) o cambio de firma |
| 1.0 | Toca datos persistentes, credenciales o autenticación |

## Decisión 4 — Pérdida y clasificación (análogo a la pérdida en centipeones)

Para cada hallazgo negativo:

```
pérdida(h) = pesoSeveridad(h) × confianza(h) × (0.5 + 0.5 × impacto(h))
```

`pérdida(jugada) = max(pérdida(h))` sobre sus hallazgos negativos (0 a 100).

### "Mejor jugada" (solo con IA)

La IA recibe la jugada y su contexto, y devuelve:
- `bestMove`: descripción y, si es breve, código de la alternativa.
- `gap`: brecha entre lo jugado y la mejor jugada: `none | minor | significant | severe`.
- `evidence`: por qué la alternativa es mejor.

Brecha → pérdida equivalente: `none` = 0, `minor` = 10, `significant` = 30,
`severe` = 60 (multiplicada por la confianza de la IA, máx. 0.7).

### Tabla de clasificación (se aplica en orden; gana la primera que cumple)

| # | Condición | Clasificación |
|---|---|---|
| 1 | Hallazgo confirmado con severidad `critical` | `blunder` |
| 2 | pérdida ≥ 30 | `mistake` |
| 3 | pérdida ≥ 12 | `dubious` |
| 4 | IA: brecha `none` + naturaleza correctiva o profiláctica con evidencia | `excellent` |
| 5 | IA: brecha `none` o `minor`, o regla positiva sin hallazgos ≥ `low` | `good` |
| 6 | Sin hallazgos relevantes | `neutral` |

Ejemplos con la fórmula:

| Caso | Cálculo | Pérdida | Resultado |
|---|---|---|---|
| `high` confirmado, símbolo local | 60 × 0.95 × 0.6 | 34,2 | Error |
| `medium`, toca credenciales | 30 × 0.85 × 1.0 | 25,5 | Dudoso |
| `medium`, símbolo local | 30 × 0.85 × 0.6 | 15,3 | Dudoso |
| `low`, cualquier impacto | 10 × 0.95 × ≤1.0 | ≤ 9,5 | No cambia la clasificación (se muestra como nota e impide `good`) |
| IA, brecha `severe` | 60 × 0.7 | 42 | Error |
| IA, brecha `significant` | 30 × 0.7 | 21 | Dudoso |

La IA sola nunca llega a `blunder`.

### Precisión de la partida

```
precisión % = 100 × (1 − Σ pérdida(jugada) / (N_jugadas × 100))
```

Es provisional: se recalibrará para que una partida "normal" del corpus quede
entre 75 % y 90 %.

## Decisión 5 — Política de bloqueo

| Modo | Comportamiento | Estado |
|---|---|---|
| `advisory` | Informa, nunca bloquea | **Predeterminado** |
| `balanced` | Bloquea solo `blunder` de reglas con `blocking: true` | MVP |
| `strict` | Bloquea además `mistake` confirmados | Fase 3 |

Se cambia el predeterminado del PRD (`balanced`) a `advisory`: una herramienta
nueva debe ganarse la confianza antes de bloquear.

## Consecuencias

- Sin IA, el MVP solo emite Bueno (por reglas positivas), Neutro, Dudoso, Error y
  Grave error. Es aceptable y se comunica así en la documentación.
- Todos los umbrales (12, 30, pesos, tope 0.7) son configurables internamente y se
  recalibran al cerrar la fase 2 con el corpus.
