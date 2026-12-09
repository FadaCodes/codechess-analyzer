/**
 * Reporte HTML autocontenido "Game Review" (ADR-007).
 * Un solo archivo: CSS y JS en línea, sin peticiones externas (lo garantiza la CSP).
 */
import type { IntegrationStatus } from "../../analysis/eslint.js";
import { findingLoss, type PolicyMode } from "../../core/evaluate.js";
import { CLASSIFICATION_ORDER, type Classification, type Game, type MoveNature, type Severity } from "../../core/schema.js";
import type { PlyView } from "../../plies/views.js";
import { CLASSIFICATION_LABEL, GAP_LABEL, NATURE_LABEL, SEVERITY_LABEL, VERDICT_LABEL } from "../labels.js";
import { CLIENT_SCRIPT } from "./client.js";
import { STYLES } from "./styles.js";

export interface HtmlReportInput {
  game: Game;
  views: ReadonlyMap<string, PlyView>;
  mode: PolicyMode;
  version: string;
  generatedAt: Date;
  ruleTitles: ReadonlyMap<string, string>;
  integrations?: { typescript: IntegrationStatus; eslint: IntegrationStatus };
}

interface ClientView extends PlyView {
  /** Línea donde "cae" la insignia: el hallazgo de mayor peso de la jugada. */
  decisive: { line: number; findingId: string } | null;
}

/** Serializa JSON para incrustarlo en <script> sin que el contenido pueda cerrarlo. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function shortSha(sha: string): string {
  return sha === "STAGED" ? "staged" : sha.slice(0, 7);
}

const VERDICT_COLOR: Record<Game["verdict"], Classification> = { allow: "good", warn: "dubious", block: "blunder" };

function integrationText(i: HtmlReportInput["integrations"]): string | null {
  if (!i) return null;
  const one = (name: string, s: IntegrationStatus) => `${s.available ? "✓" : "✗"} ${name} (${s.detail})`;
  return `Integraciones: ${one("TypeScript", i.typescript)} · ${one("ESLint", i.eslint)}`;
}

function decisiveFinding(game: Game, plyId: string): ClientView["decisive"] {
  const ply = game.moves.flatMap((m) => m.plies).find((p) => p.id === plyId);
  if (!ply || ply.findings.length === 0) return null;
  const negatives = ply.findings.filter((f) => f.kind === "negative");
  const pool = negatives.length > 0 ? negatives : ply.findings;
  const best = [...pool].sort((a, b) => findingLoss(b) - findingLoss(a))[0]!;
  return { line: best.range.startLine, findingId: best.id };
}

export function renderHtml(input: HtmlReportInput): string {
  const { game } = input;
  const range = game.head === "STAGED" ? "cambios staged" : `${shortSha(game.base)}..${shortSha(game.head)}`;

  const views: Record<string, ClientView> = {};
  for (const [id, v] of input.views) views[id] = { ...v, decisive: decisiveFinding(game, id) };

  const data = {
    meta: {
      range,
      version: input.version,
      generatedAt: input.generatedAt.toLocaleString("es", { dateStyle: "medium", timeStyle: "short" }),
      verdictKey: VERDICT_COLOR[game.verdict],
      modeNote:
        input.mode === "advisory" ? "modo advisory: informa, nunca bloquea" : "modo balanced: bloquea solo graves errores confirmados",
      integrations: integrationText(input.integrations),
    },
    labels: {
      order: CLASSIFICATION_ORDER,
      classification: Object.fromEntries(
        Object.entries(CLASSIFICATION_LABEL).map(([k, v]) => [k, { symbol: v.symbol, text: v.text }]),
      ) as Record<Classification, { symbol: string; text: string }>,
      nature: NATURE_LABEL satisfies Record<MoveNature, string>,
      severity: SEVERITY_LABEL satisfies Record<Severity, string>,
      verdict: Object.fromEntries(Object.entries(VERDICT_LABEL).map(([k, v]) => [k, v.text])),
      gap: GAP_LABEL,
    },
    ruleTitles: Object.fromEntries(input.ruleTitles),
    game,
    views,
  };

  const title = `CodeChess · Revisión de partida · ${range}`;
  // La CSP impide cualquier carga externa: el reporte no envía ni pide nada a la red.
  // Las fuentes van embebidas (font-src data:), igual que las imágenes.
  const csp = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="generator" content="CodeChess ${escapeHtml(input.version)}">
<title>${escapeHtml(title)}</title>
<style>${STYLES}</style>
</head>
<body>
<main id="app"></main>
<noscript><p style="padding:24px">Este reporte necesita JavaScript para mostrar la revisión animada. Usa <code>npx @fadacode/codechess-analyzer review --format json</code> si no puedes habilitarlo.</p></noscript>
<script type="application/json" id="cc-data">${safeJson(data)}</script>
<script>${CLIENT_SCRIPT}</script>
</body>
</html>
`;
}
