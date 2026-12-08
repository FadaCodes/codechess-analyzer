/**
 * Construcción del contexto que se envía a la IA (ADR-008).
 *
 * - Una solicitud por movimiento: el mensaje del commit, los imports de cada
 *   archivo y el diff de cada jugada con números de línea.
 * - Se omiten jugadas triviales (imports/exports), archivos excluidos y, si se
 *   supera el presupuesto de tokens, las jugadas de menor interés.
 * - Antes de enviar nada se redactan los secretos.
 */
import type { Move, Ply } from "../core/schema.js";
import type { CollectedMove } from "../plies/collect.js";
import { buildPlyView, type ViewRow } from "../plies/views.js";

export { REDACTED, redactFlaggedRows, redactSecrets } from "../rules/redact.js";
import { redactFlaggedRows, redactSecrets, secretLines } from "../rules/redact.js";
import { estimateTokens } from "./tokens.js";

export interface AiPlyInput {
  plyId: string;
  filePath: string;
  symbol: string;
  symbolKind: Ply["symbolKind"];
  /** Diff numerado de la jugada (ya redactado). */
  diff: string;
  /** Hallazgos deterministas ya detectados, para no repetirlos. */
  staticFindings: string[];
}

export interface OmittedPly {
  plyId: string;
  reason: "trivial" | "excluded" | "budget";
}

export interface AiMoveInput {
  sha: string;
  message: string;
  /** Líneas de import de cada archivo con jugadas enviadas. */
  imports: Array<{ filePath: string; text: string }>;
  plies: AiPlyInput[];
  omitted: OmittedPly[];
  /** Cantidad de secretos reemplazados por [SECRETO REDACTADO]. */
  redactions: number;
}

/** Formatea filas del diff: `+   12 | código`, `-  (11) | código`, `    12 | código`. */
export function formatRows(rows: ViewRow[]): string {
  return rows
    .map((r) => {
      if (r.kind === "gap") return `       ⋯ ${r.hidden} líneas sin cambios`;
      const sign = r.kind === "added" ? "+" : r.kind === "removed" ? "-" : " ";
      const no = r.kind === "removed" ? `(${r.oldNo})` : String(r.newNo ?? "");
      return `${sign} ${no.padStart(6)} | ${r.text}`;
    })
    .join("\n");
}

function isTrivial(p: Ply): boolean {
  return (p.symbol === "imports" || p.symbol === "exports") && p.symbolKind === "statement";
}

function importLines(source: string | null): string {
  if (!source) return "";
  return source
    .split("\n")
    .filter((l) => /^\s*(import|export\s+\{[^}]*\}\s+from|export\s+\*\s+from)\b/.test(l))
    .join("\n");
}

export interface ContextOptions {
  maxInputTokens: number;
  /** Rutas que nunca se envían (ai.exclude). */
  excluded: (path: string) => boolean;
  /** Tokens reservados para el prompt del sistema. */
  systemTokens: number;
}

export function buildMoveInput(collected: CollectedMove, move: Move, opts: ContextOptions): AiMoveInput {
  const files = new Map(collected.files.map((f) => [f.filePath, f]));
  const omitted: OmittedPly[] = [];
  let redactions = 0;

  // Prioridad: más pérdida primero; luego, las que tienen hallazgos; luego, el orden original.
  const candidates = move.plies
    .map((p, i) => ({ p, i }))
    .sort((a, b) => b.p.loss - a.p.loss || b.p.findings.length - a.p.findings.length || a.i - b.i)
    .map((x) => x.p);

  const plies: AiPlyInput[] = [];
  const usedFiles = new Set<string>();
  let budget = opts.maxInputTokens - opts.systemTokens - estimateTokens(move.message) - 200;

  for (const p of candidates) {
    if (isTrivial(p)) {
      omitted.push({ plyId: p.id, reason: "trivial" });
      continue;
    }
    if (opts.excluded(p.filePath)) {
      omitted.push({ plyId: p.id, reason: "excluded" });
      continue;
    }
    const file = files.get(p.filePath);
    if (!file) continue;
    const view = buildPlyView(file, p);
    const flagged = redactFlaggedRows(view.rows, secretLines(p.findings));
    const red = redactSecrets(formatRows(flagged.rows));
    red.count += flagged.count;
    const staticFindings = p.findings.map(
      (f) => `${f.ruleId ?? "?"} (línea ${f.range.startLine}, ${f.kind === "negative" ? f.severity : "positivo"}): ${f.explanation}`,
    );
    const cost = estimateTokens(red.text) + estimateTokens(staticFindings.join("\n")) + 40;
    const importCost = usedFiles.has(p.filePath) ? 0 : estimateTokens(importLines(file.after ?? file.before)) + 20;
    if (cost + importCost > budget) {
      omitted.push({ plyId: p.id, reason: "budget" });
      continue;
    }
    budget -= cost + importCost;
    usedFiles.add(p.filePath);
    redactions += red.count;
    plies.push({ plyId: p.id, filePath: p.filePath, symbol: p.symbol, symbolKind: p.symbolKind, diff: red.text, staticFindings });
  }

  // Se envían en el orden original del movimiento (más fácil de leer para el modelo).
  const order = new Map(move.plies.map((p, i) => [p.id, i]));
  plies.sort((a, b) => order.get(a.plyId)! - order.get(b.plyId)!);

  const imports = [...usedFiles].map((filePath) => {
    const f = files.get(filePath)!;
    const red = redactSecrets(importLines(f.after ?? f.before));
    redactions += red.count;
    return { filePath, text: red.text };
  });

  const message = redactSecrets(move.message);
  redactions += message.count;
  return { sha: move.sha, message: message.text, imports, plies, omitted, redactions };
}

/** Etiquetas que delimitan los datos del prompt: el contenido no puede cerrarlas ni abrir otras. */
const PROMPT_TAG = /<(\/?)(commit_message|imports|ply|diff|static_findings)\b/gi;

/** Neutraliza las etiquetas del prompt dentro de los datos (mensaje, diff, imports). */
export function neutralizeTags(text: string): string {
  return text.replace(PROMPT_TAG, "‹$1$2");
}

/** Escapa un valor para usarlo dentro de un atributo entre comillas. */
function attr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Mensaje de usuario: datos del movimiento. Lo estable (instrucciones) va en el prompt del sistema.
 * Todo lo que viene del repositorio se trata como dato: no puede cerrar las etiquetas que lo delimitan.
 */
export function renderUserPrompt(input: AiMoveInput): string {
  const parts: string[] = [];
  parts.push(`<commit_message>\n${neutralizeTags(input.message) || "(sin mensaje)"}\n</commit_message>`);
  for (const imp of input.imports) {
    if (imp.text.trim()) parts.push(`<imports file="${attr(imp.filePath)}">\n${neutralizeTags(imp.text)}\n</imports>`);
  }
  for (const p of input.plies) {
    const known =
      p.staticFindings.length > 0 ? `\n<static_findings>\n${neutralizeTags(p.staticFindings.join("\n"))}\n</static_findings>` : "";
    parts.push(
      `<ply id="${attr(p.plyId)}" file="${attr(p.filePath)}" symbol="${attr(p.symbol)}" kind="${p.symbolKind}">\n<diff>\n${neutralizeTags(p.diff)}\n</diff>${known}\n</ply>`,
    );
  }
  parts.push(`Evalúa cada una de las ${input.plies.length} jugadas anteriores, usando exactamente sus id.`);
  return parts.join("\n\n");
}
