# ADR-001 — Modelo de movimiento: qué se evalúa

- **Estado:** Aceptada
- **Fecha:** 2026-11-18
- **Reemplaza:** PRD v0.1 §3 y §12.5 (clasificación por archivo)

## Contexto

El PRD usa "movimiento", "jugada" y "partida" sin definir su granularidad. El
ejemplo de salida clasifica **por archivo**, pero un archivo puede contener a la
vez un cambio excelente y un error. Sin una unidad clara no se puede etiquetar el
corpus, calcular métricas ni diseñar los contratos de datos.

## Decisión

| Concepto de ajedrez | Concepto en CodeChess | Unidad técnica |
|---|---|---|
| **Partida** | Secuencia de movimientos que se revisa junta | Rango de revisiones: `base..head` (rama contra su merge-base) o el área staged contra `HEAD` |
| **Movimiento** | Un cambio confirmado por el desarrollador | **Un commit**. El área staged es un "movimiento en preparación" |
| **Jugada** | Parte del movimiento con sentido propio | **Símbolo modificado**: función, método, clase, o bloque de nivel superior tocado por uno o más hunks dentro de un archivo |
| **Hallazgo** | Evidencia sobre una jugada | `AnalysisFinding` asociado a una jugada |
| **Mejor jugada** | Lo que habría jugado el motor | Alternativa sugerida para una jugada (ver ADR-002) |

### Reglas de construcción de jugadas

1. Se obtiene el diff con `git diff --unified=0` (o `--cached` para staged).
2. Cada hunk se mapea al **nodo AST más pequeño que lo contiene** entre:
   función, método, clase, propiedad de clase, o sentencia de nivel superior.
   El mapeo se hace sobre el archivo **nuevo** (líneas añadidas/modificadas) y
   sobre el **anterior** (líneas eliminadas).
3. Hunks que caen en el mismo símbolo se agrupan en una sola jugada.
4. **Fallback**: si el archivo no es TS/JS, no parsea, o el hunk no cae en ningún
   símbolo (imports, comentarios sueltos), la jugada es el hunk mismo.
5. Archivos borrados → una jugada "eliminación de archivo". Archivos renombrados
   sin cambios → se ignoran.

### Agregación

- Cada **jugada** recibe una clasificación y una o más naturalezas.
- El **movimiento** (commit) recibe la clasificación de su peor jugada
  negativa con severidad ≥ media; si no hay ninguna, la mejor clasificación positiva
  respaldada por evidencia; si no, `neutral`.
- La **partida** recibe un resumen: conteo por clasificación, **precisión %**
  (ver ADR-002) y los "momentos clave" (jugadas con mayor pérdida o ganancia).

### Límites

- Más de **40 jugadas** o **1 500 líneas cambiadas** en un movimiento: se analizan
  las jugadas con mayor riesgo (por regla determinista) y el reporte avisa que el
  análisis es parcial. No se penaliza el commit grande; solo se informa.
- Archivos generados, lockfiles y `dist/` se excluyen por defecto.
- Los límites son configurables (`limits` en ADR-004). Si una partida supera
  `maxMovesPerGame`, se analizan los movimientos más recientes y se avisa.
  Al recortar jugadas se priorizan las de mayor pérdida y, a igual pérdida, las que
  tienen más hallazgos.

## Por qué el commit es el movimiento

- Coincide con la metáfora: en ajedrez cada turno es un movimiento.
- Git ya da límites naturales, autor, mensaje y orden: es posible reconstruir
  la "partida" de una rama sin infraestructura nueva.
- Habilita después el historial de partidas (fase 6) sin cambiar el modelo.

## Consecuencias

- El mapeo hunk → símbolo es el componente técnico más difícil del MVP y se
  trata como riesgo principal de la fase 1.
- Los commits "squash" grandes producen muchas jugadas; el límite anterior lo
  controla.
- El mensaje del commit se usa como señal de intención (naturaleza), nunca como
  prueba de calidad.
