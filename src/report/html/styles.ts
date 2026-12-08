/**
 * CSS del reporte HTML (ADR-007). Sin dependencias externas: las fuentes van embebidas.
 * Tokens y componentes según docs/GUIA_DE_DISENO.md (comparten sistema con la landing).
 * Las filas se pliegan/despliegan con la técnica `grid-template-rows: 0fr → 1fr`.
 */
import { INTER_WOFF2, JETBRAINS_MONO_WOFF2, PLAYFAIR_ITALIC_WOFF2 } from "./fonts.js";

export const STYLES = String.raw`
@font-face {
  font-family: "CC Inter"; font-style: normal; font-weight: 400 700; font-display: swap;
  src: url(data:font/woff2;base64,${INTER_WOFF2}) format("woff2");
}
@font-face {
  font-family: "CC JetBrains Mono"; font-style: normal; font-weight: 400 700; font-display: swap;
  src: url(data:font/woff2;base64,${JETBRAINS_MONO_WOFF2}) format("woff2");
}
@font-face {
  font-family: "CC Playfair Display"; font-style: italic; font-weight: 400; font-display: swap;
  src: url(data:font/woff2;base64,${PLAYFAIR_ITALIC_WOFF2}) format("woff2");
}

/* Tema oscuro (por defecto): los tokens de la landing. */
:root {
  color-scheme: dark;
  --bg: #090909;
  --panel: #101414;
  --panel-2: #ffffff0a;
  --ink: #f4f3ee;
  --ink-2: #b8b9b9;
  --quiet: #92999b;
  --line: #ffffff1c;
  --line-strong: #ffffff29;
  --accent: #e5eab3;
  --steel: #8ea8bd;
  --glass: linear-gradient(155deg, #ffffff13, #ffffff04 60%, #ffffff0b);
  --code-bg: #090c0d;
  --del-bg: #e9818924;
  --del-ink: #f4b2b7;
  --add-bg: #86c9aa21;
  --add-ink: #a6dfb8;
  --sug-bg: #a6c8e724;
  --sug-ink: #c4dcf2;
  --c-excellent: #b9a3ed;
  --c-good: #86c9aa;
  --c-neutral: #a5adb7;
  --c-dubious: #dfc28a;
  --c-mistake: #eea17b;
  --c-blunder: #e98189;
  --c-unrated: #92999b;
  --c-suggest: #a6c8e7;
  --on-k: #101010;
  --eval-light: #f4f3ee;
  --eval-dark: #1a201f;
  --square-a: #e5eab3;
  --square-b: #1b211f;
  --shadow: inset 0 1px 0 #ffffff16, 0 20px 50px #0005;
  --radius: 19px;
  --radius-sm: 10px;
  --mono: "CC JetBrains Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --sans: "CC Inter", Inter, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
  --serif: "CC Playfair Display", "Playfair Display", Georgia, serif;
}
/* Tema claro (con el botón de tema): la misma paleta, oscurecida para leerse sobre claro. */
:root[data-theme="light"] {
  color-scheme: light;
  --bg: #f4f3ee;
  --panel: #ffffff;
  --panel-2: #10141408;
  --ink: #101414;
  --ink-2: #4b5354;
  --quiet: #5e6668;
  --line: #10141421;
  --line-strong: #10141433;
  --accent: #5d6a14;
  --steel: #3f6480;
  --glass: linear-gradient(155deg, #ffffff, #f7f6f1 60%, #fbfaf6);
  --code-bg: #fafaf6;
  --del-bg: #fbe3e5;
  --del-ink: #9b1f2c;
  --add-bg: #def3e8;
  --add-ink: #1d5c40;
  --sug-bg: #e1ecf6;
  --sug-ink: #1f476e;
  --c-excellent: #6a4fc2;
  --c-good: #2c7a57;
  --c-neutral: #5d6670;
  --c-dubious: #85650c;
  --c-mistake: #b04f1a;
  --c-blunder: #b5303d;
  --c-unrated: #5e6668;
  --c-suggest: #2e5f8e;
  --on-k: #ffffff;
  --eval-light: #e4e3d9;
  --eval-dark: #2a302f;
  --square-a: #5d6a14;
  --square-b: #e9e8df;
  --shadow: 0 1px 2px #10141410, 0 10px 30px #1014140d;
}

* { box-sizing: border-box; }
html, body { margin: 0; }
body {
  background: var(--bg);
  color: var(--ink);
  font: 15px/1.55 var(--sans);
  -webkit-font-smoothing: antialiased;
}
::selection { background: var(--accent); color: var(--bg); }
button { font: inherit; color: inherit; }
a:focus-visible, button:focus-visible, input:focus-visible { outline: 2px solid var(--steel); outline-offset: 3px; }
.wrap { max-width: 1320px; margin: 0 auto; padding: 20px 16px 40px; }

/* ---------- Clasificaciones ---------- */
.k-excellent { --k: var(--c-excellent); }
.k-good { --k: var(--c-good); }
.k-neutral { --k: var(--c-neutral); }
.k-dubious { --k: var(--c-dubious); }
.k-mistake { --k: var(--c-mistake); }
.k-blunder { --k: var(--c-blunder); }
.k-unrated { --k: var(--c-unrated); }
/* Insignia: círculo con el color de la clasificación (como .rating b en la landing). */
.glyph {
  display: inline-grid; place-items: center;
  min-width: 26px; height: 26px; padding: 0 6px;
  border-radius: 999px; border: 1px solid var(--k); color: var(--k);
  background: color-mix(in srgb, var(--k) 12%, transparent);
  font: 500 12px/1 var(--mono); letter-spacing: -.02em;
}
/* Rellena, para destacar (como .grade-chip seleccionado en la landing). */
.glyph.lg { min-width: 40px; height: 40px; font-size: 17px; background: var(--k); color: var(--on-k); border-color: transparent; }
.tag { color: var(--k); font: 500 12px var(--mono); letter-spacing: .06em; }

/* ---------- Cabecera ---------- */
.top {
  display: grid; grid-template-columns: 1fr auto; gap: 16px; align-items: center;
  background: var(--glass), var(--panel); border: 1px solid var(--line-strong); border-radius: var(--radius);
  box-shadow: var(--shadow); padding: 18px 22px 18px 26px; margin-bottom: 16px;
  position: relative; overflow: hidden;
}
.top::before {
  content: ""; position: absolute; inset: 0 auto 0 0; width: 10px;
  background: repeating-conic-gradient(var(--square-a) 0 25%, var(--square-b) 0 50%) 0 0 / 10px 10px;
}
.brand { font-weight: 400; font-size: 22px; letter-spacing: -.038em; }
.brand i { font-family: var(--serif); font-style: italic; color: var(--accent); letter-spacing: -.045em; }
.brand .what { color: var(--ink-2); font-size: 15px; letter-spacing: -.01em; }
.sub { color: var(--ink-2); font-size: 13px; }
.accuracy { text-align: right; padding-right: 76px; }
.accuracy .sub { font: 11px var(--mono); color: var(--quiet); text-transform: uppercase; letter-spacing: .08em; }
.accuracy b { display: block; font-size: 39px; font-weight: 400; line-height: 1; letter-spacing: -.06em; color: var(--accent); }
.counts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.chip {
  display: inline-flex; align-items: center; gap: 6px; padding: 3px 11px 3px 4px;
  border-radius: 999px; background: var(--panel-2); border: 1px solid var(--line); font-size: 12px;
}
.verdict { margin-top: 10px; font-size: 13px; }
.verdict b { color: var(--k); font-weight: 600; }
.integrations { color: var(--quiet); font: 11px/1.5 var(--mono); margin-top: 6px; }
.sound-toggle, .theme-toggle {
  position: absolute; top: 12px; border: 1px solid var(--line-strong);
  background: var(--glass), var(--panel); border-radius: 999px; width: 32px; height: 32px; cursor: pointer; font-size: 14px;
  box-shadow: inset 0 1px 0 #ffffff16; transition: border-color .25s, box-shadow .25s;
}
.sound-toggle { right: 52px; }
.theme-toggle { right: 14px; }
.sound-toggle:hover, .theme-toggle:hover { border-color: color-mix(in srgb, var(--accent) 46%, transparent); box-shadow: 0 0 22px color-mix(in srgb, var(--accent) 6%, transparent); }

/* ---------- Gráfico de la partida ---------- */
.graph-card {
  background: var(--glass), var(--panel); border: 1px solid var(--line); border-radius: var(--radius);
  box-shadow: var(--shadow); padding: 14px 18px; margin-bottom: 16px;
}
.graph-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.graph-head h2, .side h2 { font: 500 11px/1.5 var(--mono); text-transform: uppercase; letter-spacing: .08em; color: var(--quiet); margin: 0; }
.graph { width: 100%; height: 64px; display: block; margin-top: 8px; }
.graph rect.bar { cursor: pointer; transition: opacity .2s; }
.graph rect.bar:hover { opacity: .75; }
.graph rect.cursor { fill: none; stroke: var(--accent); stroke-width: 1; vector-effect: non-scaling-stroke; transition: x .35s ease; }
.moments { display: flex; flex-wrap: wrap; gap: 6px; }
.moment {
  border: 1px solid var(--line); background: var(--panel-2); border-radius: 999px;
  padding: 2px 11px 2px 3px; font-size: 12px; cursor: pointer; display: inline-flex; gap: 6px; align-items: center;
  transition: border-color .25s;
}
.moment:hover { border-color: var(--k); }

/* ---------- Disposición principal ---------- */
.layout { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 16px; align-items: start; }
.side, .board, .analysis {
  background: var(--glass), var(--panel); border: 1px solid var(--line); border-radius: var(--radius); box-shadow: var(--shadow);
}
.side { padding: 12px; position: sticky; top: 12px; max-height: calc(100vh - 24px); overflow: auto; }
.side h2 { margin: 4px 6px 10px; }
.filter { display: flex; gap: 6px; align-items: center; font-size: 12px; color: var(--ink-2); margin: 0 4px 10px; }
.move { margin-bottom: 10px; }
.move-head { display: flex; gap: 8px; align-items: center; padding: 6px 4px; font-size: 13px; }
.move-head .sha { font-family: var(--mono); font-size: 12px; color: var(--ink-2); }
.move-head .msg { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; }
.ply-btn {
  width: 100%; display: flex; gap: 8px; align-items: center; text-align: left;
  border: 1px solid transparent; background: transparent; padding: 5px 6px 5px 14px; border-radius: var(--radius-sm); cursor: pointer; font-size: 13px;
}
.ply-btn:hover { background: var(--panel-2); }
.ply-btn[aria-current="true"] { background: var(--panel-2); border-color: var(--line); box-shadow: inset 3px 0 0 var(--k); font-weight: 600; }
.ply-btn .glyph { min-width: 22px; height: 22px; font-size: 11px; }
.ply-btn .sym { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.suppressed { font-size: 12px; color: var(--ink-2); padding: 2px 6px 0 14px; }

.main { display: grid; gap: 16px; min-width: 0; }

/* ---------- Tablero ---------- */
.board { padding: 14px; display: grid; grid-template-columns: 34px minmax(0, 1fr); gap: 14px; }
.evalbar {
  position: relative; border-radius: 999px; overflow: hidden; background: var(--eval-dark);
  min-height: 220px; border: 1px solid var(--line-strong);
}
.evalbar .fill {
  position: absolute; left: 0; right: 0; bottom: 0; background: var(--eval-light);
  transition: height .7s cubic-bezier(.2, .8, .2, 1);
}
.evalbar .val {
  position: absolute; left: 0; right: 0; bottom: 4px; text-align: center;
  font: 600 10px/1 var(--mono); color: #101414; mix-blend-mode: normal;
}
.board-head { display: flex; gap: 12px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; }
.board-head .where { min-width: 0; }
.board-head .file { font-family: var(--mono); font-size: 12px; color: var(--ink-2); overflow-wrap: anywhere; }
.board-head .symbol { font-weight: 600; font-size: 17px; letter-spacing: -.02em; overflow-wrap: anywhere; }
.board-head .natures { font-size: 12px; color: var(--ink-2); }

.frames { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin: 10px 0 0; }
/* Pestañas segmentadas, como .tabs en la landing. */
.frames .tabs {
  display: inline-flex; gap: 4px; padding: 4px; border-radius: 999px;
  background: var(--code-bg); border: 1px solid var(--line);
}
.frames .tabs button {
  border: 1px solid transparent; background: transparent; border-radius: 999px;
  padding: 6px 15px; cursor: pointer; font-size: 13px; color: var(--ink-2);
}
.frames .tabs button[aria-pressed="true"] {
  color: var(--ink); background: var(--glass), var(--panel); border-color: var(--line-strong); box-shadow: inset 0 1px 0 #ffffff20;
}
.frames .tabs button:disabled { opacity: .4; cursor: not-allowed; }
.frames .nav { margin-left: auto; display: inline-flex; gap: 4px; }
.frames .nav button {
  border: 1px solid var(--line-strong); background: var(--glass), var(--panel); border-radius: 999px; width: 38px; height: 34px; cursor: pointer;
}
.frames .nav button:hover { border-color: color-mix(in srgb, var(--accent) 46%, transparent); }
.frame-label { font-size: 12px; color: var(--ink-2); margin-top: 8px; min-height: 18px; }

/* ---------- Código ---------- */
.code {
  background: var(--code-bg); border: 1px solid var(--line); border-radius: var(--radius-sm); overflow: auto;
  font: 13px/1.6 var(--mono); padding: 6px 0; position: relative;
}
.code.variant-suggested { border-color: var(--c-suggest); box-shadow: 0 0 0 1px var(--c-suggest) inset; }
.code .empty { padding: 10px 14px; color: var(--ink-2); font-style: italic; font-family: var(--sans); }
.row {
  display: grid; grid-template-rows: 1fr;
  transition: grid-template-rows .45s ease, opacity .45s ease, background-color .45s ease;
}
.row > .in {
  min-height: 0; overflow: hidden; display: grid;
  grid-template-columns: 44px 44px 18px minmax(0, 1fr) auto; align-items: start;
}
.ln { color: var(--ink-2); text-align: right; padding-right: 8px; user-select: none; opacity: .7; }
.sign { color: var(--ink-2); user-select: none; }
.txt { white-space: pre; padding-right: 12px; transition: color .3s, text-decoration-color .3s; text-decoration: line-through 2px transparent; }
.row.gap .in { grid-template-columns: 1fr; }
.row.gap .txt { color: var(--ink-2); font-family: var(--sans); font-size: 12px; padding: 2px 14px; white-space: normal; }

/* Estado "antes": las líneas añadidas todavía no existen. */
.code[data-frame="before"] .row.add { grid-template-rows: 0fr; opacity: 0; }
.code[data-frame="before"] .row.add .badge { opacity: 0; }
.code[data-frame="before"] .row.del .sign::before { content: " "; }

/* Estado "jugado": las eliminadas se tachan (quedan visibles, como en un diff) y luego entran las añadidas. */
.code[data-frame="played"] .row.del { background: var(--del-bg); }
.code[data-frame="played"] .row.del .txt { color: var(--del-ink); text-decoration-color: var(--del-ink); transition-delay: .15s; }
.code[data-frame="played"] .row.add { background: var(--add-bg); transition-delay: .7s, .7s, .7s; }
.code[data-frame="played"] .row.add .txt { color: var(--add-ink); }
.code.variant-suggested[data-frame="played"] .row.add { background: var(--sug-bg); }
.code.variant-suggested[data-frame="played"] .row.add .txt { color: var(--sug-ink); }
.code .row.del .sign::before { content: "−"; }
.code .row.add .sign::before { content: "+"; }
.code .row.hl { box-shadow: inset 3px 0 0 var(--k); }

/* Insignia que "cae" sobre la línea decisiva, como una pieza que aterriza. */
.badge { padding: 0 10px 0 6px; align-self: center; }
.badge .glyph { min-width: 24px; height: 24px; font-size: 12px; background: var(--k); color: var(--on-k); border-color: transparent; box-shadow: 0 2px 6px rgb(0 0 0 / 25%); }
.code[data-frame="played"] .badge .glyph { animation: drop .6s cubic-bezier(.3, 1.6, .5, 1) 1.15s both; }
.code[data-frame="before"] .badge { visibility: hidden; }
@keyframes drop {
  0% { transform: translateY(-34px) scale(1.5) rotate(-12deg); opacity: 0; }
  60% { opacity: 1; }
  100% { transform: none; opacity: 1; }
}
.code.instant, .code.instant * { transition: none !important; animation: none !important; }

/* ---------- Cuadro Sugerido: el código se reacomoda como piezas de ajedrez ---------- */
.morph-wrap { position: relative; }
.morph-board { margin: 0; padding: 10px 14px; font: 13px/1.7 var(--mono); white-space: pre; tab-size: 2; }
.morph .tok { display: inline-block; white-space: pre; vertical-align: top; border-radius: 3px; position: relative; }
.morph .tok-new { color: var(--sug-ink); background: var(--sug-bg); box-shadow: 0 0 0 1px var(--c-suggest) inset; }
.morph-layer { position: absolute; inset: 0; pointer-events: none; overflow: visible; }
.morph-layer .captured {
  position: absolute; display: inline-block; white-space: pre; font: 13px/1.7 var(--mono);
  color: var(--del-ink); background: var(--del-bg); text-decoration: line-through; border-radius: 3px;
}
.frames .replay {
  border: 1px solid var(--c-suggest); color: var(--c-suggest); background: transparent;
  border-radius: 999px; padding: 4px 12px; cursor: pointer; font-size: 13px;
}
.frames .replay[hidden] { display: none; }

/* ---------- Panel de análisis ---------- */
.analysis { padding: 16px 18px; }
.analysis h2 { margin: 0 0 4px; font-size: 18px; font-weight: 500; letter-spacing: -.02em; display: flex; gap: 10px; align-items: center; }
.analysis .lead { color: var(--ink-2); margin: 0 0 12px; font-size: 13px; }
.finding {
  border: 1px solid var(--line); border-left: 3px solid var(--k); border-radius: var(--radius-sm);
  padding: 12px 14px; margin-bottom: 10px; background: var(--panel-2);
}
.finding.pos { --k: var(--c-good); }
.finding.best-move { --k: var(--c-suggest); background: var(--sug-bg); }
.finding.best-move pre { border-color: var(--c-suggest); }
.finding.neg-critical { --k: var(--c-blunder); }
.finding.neg-high { --k: var(--c-mistake); }
.finding.neg-medium { --k: var(--c-dubious); }
.finding.neg-low, .finding.neg-info { --k: var(--c-neutral); }
.finding .title { font-weight: 600; }
.finding .rule { font-family: var(--mono); font-size: 12px; color: var(--ink-2); margin-right: 6px; }
.finding .meta { font-size: 12px; color: var(--ink-2); margin: 2px 0 6px; }
.finding pre {
  margin: 6px 0; padding: 8px 10px; background: var(--code-bg); border: 1px solid var(--line);
  border-radius: 9px; font: 12px/1.6 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere;
}
.finding .todo { margin-top: 6px; }
.finding .todo b { color: var(--k); }
.fix-btn {
  margin-top: 8px; border: 1px solid var(--c-suggest); color: var(--c-suggest); background: transparent;
  border-radius: 999px; padding: 5px 14px; cursor: pointer; font-size: 13px; font-weight: 500;
  transition: background .25s;
}
.fix-btn:hover { background: var(--sug-bg); }
.note { font-size: 12px; color: var(--ink-2); border-top: 1px dashed var(--line); padding-top: 8px; margin-top: 6px; }
.empty-state { padding: 40px 20px; text-align: center; color: var(--ink-2); }

footer { margin-top: 22px; text-align: center; color: var(--quiet); font: 11px/1.6 var(--mono); }
kbd {
  font: 11px var(--mono); border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 4px;
  padding: 0 4px; background: var(--panel-2);
}

@media (max-width: 900px) {
  .layout { grid-template-columns: minmax(0, 1fr); }
  .side { position: static; max-height: none; }
  .top { grid-template-columns: 1fr; }
  .accuracy { text-align: left; padding-right: 0; }
  .board { grid-template-columns: 22px minmax(0, 1fr); padding: 10px; gap: 10px; }
  .row > .in { grid-template-columns: 34px 34px 14px minmax(0, 1fr) auto; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; }
}
`;
