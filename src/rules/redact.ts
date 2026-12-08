/**
 * Redacción de secretos (ADR-008). Se aplica a todo lo que sale de CodeChess con código
 * del repositorio: el prompt de la IA, los reportes (terminal, JSON y HTML) y la
 * evidencia de los hallazgos. Es una defensa adicional, no una garantía.
 */
import type { AnalysisFinding } from "../core/schema.js";
import type { PlyView, ViewRow } from "../plies/views.js";
import { KNOWN_SECRET_PATTERNS } from "./security.js";

export const REDACTED = "[SECRETO REDACTADO]";

/**
 * Asignación a un nombre de credencial: `token = "…"`, `token: string = "…"`,
 * `{ password: "…" }`, `"x-api-key": "…"`. El valor no puede ser una plantilla (`${…}`).
 */
const SENSITIVE_ASSIGNMENT =
  /((?:password|passwd|pwd|pass|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth|bearer|credential|dsn|cookie|session)[\w-]*["']?\s*(?::\s*[\w.<>[\]|]+\s*)?[:=]\s*)(["'`])(?!\$\{)([^"'`\s]{8,})\2/gi;
const PRIVATE_KEY_BLOCK = /-----BEGIN ([A-Z0-9 ]*)PRIVATE KEY-----[\s\S]*?-----END \1PRIVATE KEY-----/g;
/**
 * Una línea que solo contiene base64 largo (cuerpo de una clave cuyo BEGIN/END quedó
 * fuera del texto, p. ej. plegado en el diff). Admite el prefijo de `formatRows`.
 */
const KEY_MATERIAL_LINE = /(^|\| )(\s*)[A-Za-z0-9+/]{40,}={0,2}[ \t]*$/gm;
/** Credenciales sin un nombre que las delate: se redacta solo el valor. */
const VALUE_PATTERNS: Array<{ regex: RegExp; replace: (...groups: string[]) => string }> = [
  // Authorization: Bearer <token> / Basic <base64>
  { regex: /\b(Bearer|Basic)(\s+)[A-Za-z0-9._~+/=-]{12,}/g, replace: (_m, scheme, space) => `${scheme}${space}${REDACTED}` },
  // postgres://usuario:contraseña@host
  { regex: /\b([a-z][a-z0-9+.-]*:\/\/[^\s:@/"'`]+:)[^\s@/"'`]+@/gi, replace: (_m, prefix) => `${prefix}${REDACTED}@` },
  // JWT
  { regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, replace: () => REDACTED },
];

/** Reemplaza credenciales reconocibles por [SECRETO REDACTADO]. */
export function redactSecrets(text: string): { text: string; count: number } {
  let count = 0;
  const hit = () => {
    count++;
    return REDACTED;
  };
  let out = text.replace(PRIVATE_KEY_BLOCK, hit).replace(KEY_MATERIAL_LINE, (_m, lead: string, space: string) => {
    count++;
    return `${lead}${space}${REDACTED}`;
  });
  for (const p of KNOWN_SECRET_PATTERNS) {
    out = out.replace(new RegExp(p.regex.source, "g"), hit);
  }
  for (const p of VALUE_PATTERNS) {
    out = out.replace(p.regex, (...args: string[]) => {
      count++;
      return p.replace(...args);
    });
  }
  out = out.replace(SENSITIVE_ASSIGNMENT, (_m, prefix: string, quote: string) => {
    count++;
    return `${prefix}${quote}${REDACTED}${quote}`;
  });
  return { text: out, count };
}

/** Reglas cuyos hallazgos señalan una línea con una credencial: esa línea nunca se envía. */
const SECRET_RULES = new Set(["SEC-SECRET-001", "SEC-SECRET-002"]);

/** Oculta por completo las filas (del archivo nuevo) donde una regla detectó una credencial. */
export function redactFlaggedRows(rows: ViewRow[], flagged: ReadonlySet<number>): { rows: ViewRow[]; count: number } {
  let count = 0;
  const out = rows.map((r) => {
    if (r.kind === "gap" || r.kind === "removed" || r.newNo === undefined || !flagged.has(r.newNo)) return r;
    if (r.text.trim() === REDACTED) return r;
    count++;
    return { ...r, text: `${r.text.match(/^\s*/)?.[0] ?? ""}${REDACTED}` };
  });
  return { rows: out, count };
}

/** Líneas (del archivo nuevo) donde una regla de secretos encontró una credencial. */
export function secretLines(findings: readonly AnalysisFinding[]): Set<number> {
  const lines = new Set<number>();
  for (const f of findings) {
    if (!f.ruleId || !SECRET_RULES.has(f.ruleId)) continue;
    for (let l = f.range.startLine; l <= f.range.endLine; l++) lines.add(l);
  }
  return lines;
}

/** Vista de una jugada sin secretos: oculta las líneas señaladas y redacta el resto. */
export function redactPlyView(view: PlyView, flagged: ReadonlySet<number>): PlyView {
  const rows = redactFlaggedRows(view.rows, flagged).rows.map((r) => (r.kind === "gap" ? r : { ...r, text: redactSecrets(r.text).text }));
  const suggestions = view.suggestions.map((sug) => {
    const from = sug.from
      .split("\n")
      .map((line, i) => (flagged.has(sug.startLine + i) ? `${line.match(/^\s*/)?.[0] ?? ""}${REDACTED}` : line))
      .join("\n");
    return {
      ...sug,
      description: redactSecrets(sug.description).text,
      from: redactSecrets(from).text,
      to: redactSecrets(sug.to).text,
    };
  });
  return { ...view, rows, suggestions };
}
