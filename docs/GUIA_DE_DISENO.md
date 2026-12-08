# Guía de diseño

El reporte HTML de CodeChess y la landing comparten un mismo sistema visual. Esta guía
es la referencia para los dos. Hay dos fuentes de verdad:

- **Lo visual** (colores, tipografía, superficies) sale de la landing:
  `codechess-analyzer-landing/src/views/home/home.css`.
- **El significado** (clasificaciones, símbolos, etiquetas) sale del analizador:
  [`src/report/labels.ts`](../src/report/labels.ts) y
  [ADR-002](fase-0/ADR-002-sistema-de-evaluacion.md).

Implementación en el reporte: [`src/report/html/styles.ts`](../src/report/html/styles.ts).

## Principios

- **Oscuro primero.** El tema oscuro es el de la marca y el valor por defecto. El
  reporte ofrece además un tema claro con el botón ◐, que se recuerda en el navegador.
- **Nunca solo color** (RNF-10). Cada clasificación lleva símbolo y texto.
- **Autocontenido.** El reporte no pide nada a la red: las fuentes van embebidas y la
  CSP solo admite `data:`.
- **El movimiento explica.** Las animaciones muestran qué cambió (antes → jugado →
  sugerido), no decoran. Con `prefers-reduced-motion` se desactivan.

## Color

### Base

| Token | Oscuro | Claro | Uso |
|---|---|---|---|
| `--bg` | `#090909` | `#f4f3ee` | Fondo de la página |
| `--panel` | `#101414` | `#ffffff` | Tarjetas y paneles (con `--glass` encima) |
| `--ink` | `#f4f3ee` | `#101414` | Texto principal |
| `--ink-2` | `#b8b9b9` | `#4b5354` | Texto secundario (en la landing: `--muted`) |
| `--quiet` | `#92999b` | `#5e6668` | Etiquetas pequeñas, pie |
| `--accent` | `#e5eab3` | `#5d6a14` | Acento: la marca, la precisión, la selección |
| `--steel` | `#8ea8bd` | `#3f6480` | Anillo de foco |
| `--line` | `#ffffff1c` | `#10141421` | Bordes finos |
| `--line-strong` | `#ffffff29` | `#10141433` | Bordes de botones y controles |
| `--glass` | degradado `#ffffff13 → #ffffff04 → #ffffff0b` | degradado blanco | Superficie "vidrio" |

### Clasificaciones

Los nombres coinciden con los de la landing (`--excellent`, `--good`…). En el reporte
llevan el prefijo `--c-`.

| Clasificación | Símbolo | Etiqueta | Oscuro | Claro |
|---|---|---|---|---|
| `excellent` | `!` | Excelente | `#b9a3ed` | `#6a4fc2` |
| `good` | `✓` | Bueno | `#86c9aa` | `#2c7a57` |
| `neutral` | `·` | Neutro | `#a5adb7` | `#5d6670` |
| `dubious` | `?!` | Dudoso | `#dfc28a` | `#85650c` |
| `mistake` | `?` | Error | `#eea17b` | `#b04f1a` |
| `blunder` | `??` | Grave error | `#e98189` | `#b5303d` |
| `unrated` | `–` | Sin evaluar | `#92999b` | `#5e6668` |

**Por qué `!` y no `!!` para Excelente.** En notación de ajedrez `!!` es "Brillante".
ADR-002 reserva Brillante y no lo emite hasta que el corpus demuestre que se distingue
de Excelente. Por eso Excelente usa `!`, Bueno `✓` y Neutro `·`. La landing usa los
mismos símbolos.

### Código y jugada sugerida

| Token | Oscuro | Claro | Uso |
|---|---|---|---|
| `--code-bg` | `#090c0d` | `#fafaf6` | Fondo del código |
| `--add-bg` / `--add-ink` | `#86c9aa21` / `#a6dfb8` | `#def3e8` / `#1d5c40` | Líneas añadidas |
| `--del-bg` / `--del-ink` | `#e9818924` / `#f4b2b7` | `#fbe3e5` / `#9b1f2c` | Líneas quitadas y piezas capturadas |
| `--c-suggest` | `#a6c8e7` | `#2e5f8e` | Borde y botones de la jugada sugerida |
| `--sug-bg` / `--sug-ink` | `#a6c8e724` / `#c4dcf2` | `#e1ecf6` / `#1f476e` | Piezas nuevas de la jugada sugerida |

**Contraste.** Todo texto cumple ≥ 4.5:1 sobre su fondo en los dos temas (WCAG AA):
el mínimo es 6.4:1 en oscuro y 4.7:1 en claro. Las insignias rellenas usan
`--on-k`: `#101010` en oscuro y blanco en claro.

## Tipografía

| Familia | Token | Uso |
|---|---|---|
| Inter | `--sans` | Texto y títulos. Títulos en peso 400 con tracking negativo (`-0.02em` a `-0.06em`) |
| JetBrains Mono | `--mono` | Código, hashes, símbolos de clasificación, etiquetas en versalitas (11 px, `uppercase`, `letter-spacing: .08em`) |
| Playfair Display *italic* | `--serif` | Solo el acento de la marca: code*chess*, en `--accent` |

- Escala del reporte: cuerpo 15 px; títulos de panel 17–18 px; marca 22 px;
  precisión 39 px en `--accent` con `letter-spacing: -.06em` (como las cifras de la
  landing).
- En el reporte, las fuentes van embebidas en WOFF2 y recortadas a latín (~108 KB en
  total). Se generan con `node scripts/build-fonts.mjs ../codechess-analyzer-landing/fonts-src`,
  que escribe `src/report/html/fonts.ts`. Licencia SIL OFL 1.1: ver
  [`fonts/`](../fonts/).

## Forma

| Elemento | Radio | Detalle |
|---|---|---|
| Paneles y tarjetas | `--radius` 19 px | `--glass` sobre `--panel`, borde `--line`, sombra `--shadow` |
| Código, hallazgos, jugadas de la lista | `--radius-sm` 10 px | Hallazgos con borde izquierdo de 3 px en el color de la clasificación |
| Botones, pestañas, chips, barra de evaluación | 999 px (píldora) | Hover: borde con el acento al 46 % y un brillo suave |

- **Pestañas Antes / Jugado / Sugerido:** riel `--code-bg`; la pestaña activa lleva
  `--glass` y borde `--line-strong` (igual que `.tabs` en la landing).
- **Insignias:** círculo con borde y fondo al 12 % del color de la clasificación (como
  `.rating b` en la landing). La grande y la que cae sobre la línea van rellenas (como
  `.grade-chip` seleccionado).
- **Foco:** `2px solid var(--steel)`, separado 3 px.

## Movimiento

Las animaciones del reporte son parte de la lectura y **no se cambian al reestilizar**.
Un cambio de diseño toca tokens y forma, nunca selectores, duraciones ni fotogramas:

- **Antes → Jugado:** las filas se pliegan y despliegan (`grid-template-rows`, 0.45 s),
  lo quitado se tacha y lo añadido entra a los 0.7 s. La insignia "cae" sobre la línea
  decisiva (`@keyframes drop`, a los 1.15 s). El cliente cambia de cuadro a los 450 ms.
- **Sugerido:** el código se reacomoda como piezas de ajedrez (`playMorph` en
  `client.ts`). Las piezas que se mueven se levantan y aterrizan, las capturadas salen
  tachadas y las nuevas entran resaltadas con `--sug-*`. El botón "Repetir" la vuelve
  a reproducir.
- **Sonido:** golpes de madera y un acorde para la mejor jugada (Web Audio, sin
  archivos). Se puede silenciar y se recuerda.
- `prefers-reduced-motion: reduce` desactiva transiciones y animaciones.
