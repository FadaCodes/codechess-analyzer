# ADR-007 — Reporte HTML "Game Review" animado

- **Estado:** Aceptada
- **Fecha:** 2026-11-18
- **Modifica:** el plan inicial (documento interno), que dejaba el reporte visual para la v0.5; se adelanta a la v0.1 para el reporte de una partida

## Contexto

El reporte de terminal enumera los hallazgos, pero no transmite la idea central del
producto: revisar una partida como en una app de ajedrez, jugada a jugada, viendo qué
cambió y qué habría sido mejor. Hacía falta una vista visual con animación entre el
código anterior y el nuevo, y una recomendación de qué hacer.

## Decisión

`codechess review --format html [--out <archivo>] [--open]` genera **un único archivo
HTML autocontenido**. Por defecto se escribe en
`.codechess/reports/review-<commit>.html`.

### Experiencia
- **Lista de movimientos y jugadas.** Por defecto muestra las que tienen hallazgos o
  no son neutras; se puede activar "mostrar neutras".
- **Tablero** con tres cuadros: **Antes**, **Jugado** y **Sugerido**.
  - Al pasar de Antes a Jugado, las líneas eliminadas se tachan en rojo y las
    añadidas se despliegan en verde.
  - La insignia de la clasificación (`?!`, `??`, `✓`…) cae sobre la línea del
    hallazgo de mayor pérdida.
- **Barra de evaluación vertical** con la precisión acumulada, como la de los
  motores de ajedrez.
- **Gráfico de la partida** con la pérdida de cada jugada, más los **momentos clave**.
- **Panel de análisis**: evidencia, explicación y "Qué hacer" (`suggestion`).
- **Atajos de teclado:** ← → para moverse entre jugadas, 1 2 3 para los cuadros,
  espacio para reproducir.
- **Tema** oscuro por defecto y claro con un botón. Colores, tipografía y forma siguen
  la [guía de diseño](../GUIA_DE_DISENO.md), común con la landing.
- **`prefers-reduced-motion`:** sin animaciones.

### Jugada sugerida sin IA
Los hallazgos pueden traer un `fix` (campo opcional y aditivo en `AnalysisFinding`):
ediciones por línea sobre el archivo nuevo. Solo se proponen cuando el arreglo es
seguro y obvio:

| Regla | Arreglo |
|---|---|
| `TEST-ONLY-001` | Quitar `.only` |
| `DEBUG-001` | Borrar la línea, solo si la sentencia la ocupa completa |
| `ROB-FLOAT-001` | Anteponer `await`, solo dentro de una función `async` |

Las demás reglas muestran su recomendación en texto y la nota "la jugada con código
llegará con la IA (fase 2)". La "mejor jugada" con código para cualquier hallazgo es
trabajo de la capa de IA (ADR-002, decisión 4).

### Por qué un archivo y no un servidor
- Se abre con doble clic, funciona offline y se puede adjuntar a un PR o un ticket.
- No hay puertos, procesos ni dependencias que mantener.
- Más adelante, la extensión de VSCode (fase 5) puede reutilizar el mismo renderer
  dentro de un webview.

### Seguridad y privacidad
- **CSP** `default-src 'none'`: la página no puede cargar ni enviar nada a la red.
  No hay CDN, fuentes externas ni analítica.
- Los datos van en `<script type="application/json">`. Antes de incrustarlos se
  escapan `<`, `>`, `&`, U+2028 y U+2029 para que el código analizado no pueda
  cerrar la etiqueta.
- El JavaScript de la página inserta todo el contenido del repositorio con
  `textContent`, nunca con `innerHTML`. Un test ejecuta la página en jsdom con
  código malicioso (`</script><script>…`, `<img onerror>`) y verifica que no se
  ejecuta.
- El archivo **contiene código del repositorio**: la CLI y el pie de página lo
  advierten. `.codechess/` está en el `.gitignore`.

## Consecuencias

- El JSON de `--format json` no cambia, salvo el campo opcional `fix`. Las vistas
  antes/después solo se construyen con `withViews` (cuando se pide HTML).
- El reporte de una rama de 80 jugadas pesa ~190 kB.
- Las vistas usan un diff LCS sobre la región del símbolo (hasta 400×400 líneas).
  Por encima de ese tamaño usan las líneas que marca git. Los tramos de más de 6
  líneas sin cambios se pliegan.
- Pendiente: probar visualmente en Safari, Firefox y Chrome. La lógica está
  verificada con jsdom, que no calcula el layout.

## Actualización (19-nov-2026): reacomodo de piezas y sonido

El cuadro **Sugerido** ya no muestra un diff estático. El código jugado se
**reacomoda como piezas de ajedrez** hasta la jugada sugerida:

- **Tokens y emparejamiento:** el código se separa en tokens. Se emparejan primero con
  LCS (lo que mantiene el orden) y después por igualdad (las palabras que cambiaron
  de lugar viajan en lugar de desaparecer).
- **Animación (FLIP con la Web Animations API):**
  - las piezas que cambian de casilla se levantan, viajan en arco y aterrizan;
  - las que sobran salen del tablero como capturadas;
  - las nuevas bajan y se colocan.

  Con `prefers-reduced-motion`, o sin `element.animate`, se muestra directamente la
  posición final.
- **Sonido sintetizado con Web Audio:** "clac" de madera al aterrizar, captura y un
  acorde final de "mejor jugada".
  - No usa archivos ni red, y no requiere cambiar la CSP.
  - Topes de 8 "clacs" y 3 capturas por animación.
  - Solo suena tras una acción del usuario. Se silencia con 🔊/🔇 y la preferencia se
    recuerda.
- **Fuentes de la sugerencia:** la mejor jugada de la IA (primero) y los arreglos
  automáticos de las reglas.
- **Botón deshabilitado:** si "Sugerido" no está disponible, el botón explica el
  motivo.
- **Seguridad:** todo el código se inserta con `textContent`. Hay un test que intenta
  inyectar HTML desde el código sugerido y verifica que no se ejecute.
