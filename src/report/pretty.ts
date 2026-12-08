/**
 * Reporte de terminal "Game Review" (ADR-001, ADR-002).
 */
import pc from "picocolors";
import type { IntegrationStatus } from "../analysis/eslint.js";
import type { PolicyMode } from "../core/evaluate.js";
import { CLASSIFICATION_ORDER, type AnalysisFinding, type Classification, type Game, type Ply } from "../core/schema.js";
import { badge, CLASSIFICATION_LABEL, GAP_LABEL, NATURE_LABEL, SEVERITY_LABEL, VERDICT_LABEL } from "./labels.js";
import { terminalSafe, terminalSafeDeep } from "./terminal.js";

export interface PrettyOptions {
  mode: PolicyMode;
  verbose: boolean;
  ruleTitles: ReadonlyMap<string, string>;
  integrations?: { typescript: IntegrationStatus; eslint: IntegrationStatus };
}

function integrationText(name: string, s: IntegrationStatus): string {
  // El detalle puede traer el mensaje de error del ESLint del repo.
  const detail = pc.dim(`(${terminalSafe(s.detail)})`);
  return s.available ? `${pc.green("✓")} ${name} ${detail}` : `${pc.dim("✗")} ${name} ${detail}`;
}

const RULE = "━".repeat(56);

function indent(text: string, n: number): string {
  const pad = " ".repeat(n);
  return text
    .split("\n")
    .map((l) => pad + l)
    .join("\n");
}

function shortSha(sha: string): string {
  return sha === "STAGED" ? "staged" : sha.slice(0, 7);
}

function formatFinding(f: AnalysisFinding, titles: ReadonlyMap<string, string>, verbose: boolean): string[] {
  const title = (f.ruleId && titles.get(f.ruleId)) ?? f.ruleId ?? "IA";
  const where = f.range.startLine === f.range.endLine ? `L${f.range.startLine}` : `L${f.range.startLine}-${f.range.endLine}`;
  const out: string[] = [];
  if (f.kind === "positive") {
    out.push(`${pc.green("+")} ${pc.bold(f.ruleId ?? "IA")} · ${title} ${pc.dim(`(${where})`)}`);
    out.push(indent(pc.dim(f.explanation), 2));
    if (verbose) out.push(indent(pc.dim(f.evidence), 2));
    return out;
  }
  const meta = `${where} · severidad ${SEVERITY_LABEL[f.severity]} · confianza ${f.confidence.toFixed(2)} · impacto ${f.impact.toFixed(1)}`;
  out.push(`${pc.red("−")} ${pc.bold(f.ruleId ?? "IA")} · ${title} ${pc.dim(`(${meta})`)}`);
  out.push(indent(pc.cyan(f.evidence), 2));
  out.push(indent(f.explanation, 2));
  if (f.suggestion) out.push(indent(`${pc.bold("Sugerencia:")} ${f.suggestion}`, 2));
  return out;
}

function formatPly(p: Ply, opts: PrettyOptions): string[] {
  const natures = p.natures.map((n) => NATURE_LABEL[n]).join(" + ");
  const loss = p.loss > 0 ? pc.dim(` · pérdida ${p.loss}`) : "";
  const lines = [`${badge(p.classification)} ${p.filePath} · ${pc.bold(p.symbol)}  ${pc.dim(natures)}${loss}`];
  for (const f of p.findings) lines.push(...formatFinding(f, opts.ruleTitles, opts.verbose).map((l) => indent(l, 6)));
  if (p.bestMove) {
    lines.push(indent(`${pc.blue("★")} ${pc.bold("Mejor jugada")} ${pc.dim(`(IA · ${GAP_LABEL[p.bestMove.gap]})`)}: ${p.bestMove.description}`, 6));
    if (p.bestMove.code) lines.push(indent(pc.blue(p.bestMove.code), 10));
  }
  return lines;
}

export function renderPretty(untrusted: Game, opts: PrettyOptions): string {
  // Mensajes, rutas, código y textos de la IA vienen de fuera: sin secuencias de control.
  const game = terminalSafeDeep(untrusted);
  const out: string[] = [];
  const plies = game.moves.flatMap((m) => m.plies);
  const range = game.head === "STAGED" ? "cambios staged" : `${shortSha(game.base)}..${shortSha(game.head)}`;

  out.push(pc.bold("♟ CODECHESS · REVISIÓN DE PARTIDA"));
  out.push(pc.dim(RULE));
  out.push(`Partida: ${range} · ${game.moves.length} movimiento(s) · ${plies.length} jugada(s)`);
  out.push(`Precisión: ${pc.bold(`${game.accuracy} %`)}`);
  if (opts.integrations) {
    const { typescript, eslint } = opts.integrations;
    out.push(`Integraciones: ${integrationText("TypeScript", typescript)}  ·  ${integrationText("ESLint", eslint)}`);
  }

  game.moves.forEach((move, i) => {
    const subject = move.message.split("\n")[0] || pc.dim("(sin mensaje)");
    out.push("");
    out.push(`${pc.bold(`${i + 1}.`)} ${pc.cyan(shortSha(move.sha))}  ${subject}  ${badge(move.classification, 0)}`);
    if (move.partial) out.push(pc.yellow("   Movimiento grande: se muestran solo las jugadas de mayor riesgo."));
    if (move.plies.length === 0) out.push(pc.dim("   Sin jugadas TS/JS."));

    const shown = opts.verbose
      ? move.plies
      : move.plies.filter((p) => p.classification !== "neutral" || p.findings.length > 0 || (p.bestMove && p.bestMove.gap !== "none"));
    for (const p of shown) out.push(...formatPly(p, opts).map((l) => indent(l, 3)));
    const hidden = move.plies.length - shown.length;
    if (hidden > 0) out.push(pc.dim(`   ${hidden} jugada(s) neutra(s) sin hallazgos (usa --verbose para verlas)`));
    if (move.suppressions.length > 0) {
      out.push(pc.dim(`   ${move.suppressions.length} hallazgo(s) suprimido(s) con codechess-ignore${opts.verbose ? ":" : " (usa --verbose para ver los motivos)"}`));
      if (opts.verbose) {
        for (const s of move.suppressions) out.push(pc.dim(`     ${s.filePath}:${s.line} ${s.ruleId} — ${s.reason}`));
      }
    }
  });

  out.push("");
  out.push(pc.dim(RULE));
  out.push(pc.bold("RESULTADO DE LA PARTIDA"));
  const counts = new Map<Classification, number>();
  for (const p of plies) counts.set(p.classification, (counts.get(p.classification) ?? 0) + 1);
  out.push(
    "  " +
      CLASSIFICATION_ORDER.map((c) => {
        const l = CLASSIFICATION_LABEL[c];
        return l.paint(`${l.symbol} ${l.text.toLowerCase()} ${counts.get(c) ?? 0}`);
      }).join(pc.dim("  ·  ")),
  );

  if (game.keyMoments.length > 0) {
    out.push("");
    out.push(pc.bold("  Momentos clave"));
    const byId = new Map(plies.map((p) => [p.id, p]));
    game.keyMoments.forEach((k, i) => {
      const p = byId.get(k.plyId);
      if (p) out.push(`  ${i + 1}. ${badge(p.classification, 0)} ${p.filePath} · ${p.symbol} ${pc.dim(`(pérdida ${p.loss})`)}`);
    });
  }

  const v = VERDICT_LABEL[game.verdict];
  const modeNote =
    opts.mode === "advisory"
      ? "modo advisory: informa, nunca bloquea"
      : "modo balanced: bloquea solo graves errores confirmados";
  out.push("");
  out.push(`Veredicto: ${v.paint(v.text)} ${pc.dim(`(${modeNote})`)}`);
  out.push(pc.dim("♟ CodeChess — Think before you commit."));
  return out.join("\n");
}
