/**
 * Extracción de casos candidatos para el corpus desde la historia de un repositorio.
 *
 * Los candidatos se escriben en `corpus/candidates/` con las etiquetas en "PENDIENTE":
 * la persona que etiqueta decide la clasificación sin ver primero la opinión de
 * CodeChess, que queda aparte en `prediction.json` (para evitar el sesgo de anclaje).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { analyzeGame } from "../analysis/analyze.js";
import { natureFromCommit } from "../core/evaluate.js";
import type { Classification, Move } from "../core/schema.js";
import { readFileAt, resolveGame } from "../git/repo.js";
import { isAnalyzable } from "../plies/build-plies.js";

export const PENDING = "PENDIENTE";

const PRIVATE_KEY_BLOCK = /-----BEGIN ([A-Z0-9 ]*)PRIVATE KEY-----[\s\S]*?-----END \1PRIVATE KEY-----/g;

/**
 * Redacta el cuerpo de las claves privadas PEM: los caracteres base64 se reemplazan
 * por "X" del mismo largo, para conservar líneas y columnas. Las cabeceras quedan,
 * así que SEC-SECRET-001 sigue disparándose, pero el material ya no es una clave.
 * Evita copiar secretos (aunque sean de prueba) al corpus y que el push sea bloqueado.
 */
/**
 * Quita los correos de los trailers (`Co-authored-by: Nombre <correo>`): el corpus
 * se publica y no necesita datos de contacto de terceros. Conserva el nombre.
 */
export function stripEmails(message: string): string {
  return message.replace(/\s*<[^<>\s@]+@[^<>\s]+>/g, "");
}

export function redactPrivateKeys(text: string): { text: string; redacted: number } {
  let redacted = 0;
  const out = text.replace(PRIVATE_KEY_BLOCK, (block) => {
    redacted++;
    const header = /^-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.exec(block)![0];
    const footer = /-----END [A-Z0-9 ]*PRIVATE KEY-----$/.exec(block)![0];
    const body = block.slice(header.length, block.length - footer.length).replace(/[A-Za-z0-9+/=]{8,}/g, (m) => "X".repeat(m.length));
    return header + body + footer;
  });
  return { text: out, redacted };
}

export interface CandidateLimits {
  /** Máximo de jugadas por caso (más es difícil de etiquetar bien). */
  maxPlies: number;
  maxFiles: number;
}

export interface Candidate {
  move: Move;
  score: number;
  reasons: string[];
}

/** Puntúa un movimiento según lo informativo que sería para el corpus. */
export function scoreMove(move: Move): Candidate {
  const findings = move.plies.flatMap((p) => p.findings);
  const reasons: string[] = [];
  let score = 0;
  const negatives = findings.filter((f) => f.kind === "negative");
  if (negatives.length > 0) {
    score += 3;
    reasons.push(`hallazgos negativos: ${[...new Set(negatives.map((f) => f.ruleId))].join(", ")}`);
  }
  if (findings.some((f) => f.ruleId === "CORR-FIX-001")) {
    score += 3;
    reasons.push("corrige un problema previo");
  }
  if (natureFromCommit(move.message) === "corrective") {
    score += 2;
    reasons.push("commit fix:");
  }
  const positives = findings.filter((f) => f.kind === "positive" && f.ruleId !== "CORR-FIX-001");
  if (positives.length > 0) {
    score += 1;
    reasons.push(`señales positivas: ${[...new Set(positives.map((f) => f.ruleId))].join(", ")}`);
  }
  if (findings.length === 0) reasons.push("sin hallazgos (sirve para medir neutros)");
  return { move, score, reasons };
}

/**
 * Elige candidatos variados: reparte el cupo entre las clasificaciones que da
 * CodeChess para no llenar el corpus de un solo tipo de caso.
 */
export function pickCandidates(moves: Move[], max: number, limits: CandidateLimits): Candidate[] {
  const eligible = moves
    .filter((m) => m.plies.length > 0 && m.plies.length <= limits.maxPlies && !m.partial)
    .filter((m) => new Set(m.plies.map((p) => p.filePath)).size <= limits.maxFiles)
    .map(scoreMove);

  const buckets = new Map<Classification, Candidate[]>();
  for (const c of eligible) {
    const list = buckets.get(c.move.classification) ?? [];
    list.push(c);
    buckets.set(c.move.classification, list);
  }
  for (const list of buckets.values()) list.sort((a, b) => b.score - a.score);

  const picked: Candidate[] = [];
  while (picked.length < max && [...buckets.values()].some((l) => l.length > 0)) {
    for (const list of buckets.values()) {
      const next = list.shift();
      if (next && picked.length < max) picked.push(next);
    }
  }
  return picked;
}

export interface ExtractOptions {
  repoUrl: string;
  license: string;
  startId: number;
  outDir: string;
  /** Proporción de casos de calibración (el resto, de prueba). */
  calibrationRatio?: number;
}

/** Escribe un candidato: before/, after/, case.json (sin etiquetar) y prediction.json. */
export async function writeCandidate(root: string, c: Candidate, id: number, opts: ExtractOptions): Promise<string> {
  const caseId = `C${String(id).padStart(3, "0")}`;
  const slug = (c.move.message.split("\n")[0] ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  const dir = join(opts.outDir, `${caseId}-${slug || "commit"}`);

  const raw = await resolveGame(root, { kind: "commit", rev: c.move.sha });
  const rawMove = raw.moves[0]!;
  let redactedKeys = 0;
  for (const file of rawMove.files) {
    const path = file.newPath ?? file.oldPath!;
    if (file.binary || !isAnalyzable(path)) continue;
    for (const [side, rev, p] of [
      ["before", rawMove.beforeRev, file.oldPath],
      ["after", rawMove.afterRev, file.newPath],
    ] as const) {
      if (p === null) continue;
      const content = await readFileAt(raw.root, rev, p);
      if (content === null) continue;
      const { text, redacted } = redactPrivateKeys(content);
      redactedKeys += redacted;
      const out = join(dir, side, p);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, text);
    }
  }
  mkdirSync(join(dir, "before"), { recursive: true });
  mkdirSync(join(dir, "after"), { recursive: true });

  const ratio = opts.calibrationRatio ?? 0.7;
  const split = (id * 7) % 10 < ratio * 10 ? "calibration" : "test";
  const meta = {
    id: caseId,
    title: c.move.message.split("\n")[0] ?? caseId,
    source: { type: "repo", repo: opts.repoUrl, commit: c.move.sha, license: opts.license },
    split,
    commitMessage: stripEmails(c.move.message),
    context: "",
    ambiguous: false,
    expected: {
      move: { classification: PENDING, natures: [] },
      plies: c.move.plies.map((p) => ({
        file: p.filePath,
        symbol: p.symbol,
        classification: PENDING,
        natures: [],
        expectedRules: [],
        forbiddenRules: [],
        bestMove: PENDING,
        rationale: PENDING,
      })),
    },
    reviewed: false,
    notes:
      `Candidato extraído automáticamente (${c.reasons.join("; ")}). Etiquetar antes de mover a corpus/cases/.` +
      (redactedKeys > 0 ? ` Se redactaron ${redactedKeys} clave(s) privada(s) de prueba (cuerpo reemplazado por X).` : ""),
  };
  writeFileSync(join(dir, "case.json"), `${JSON.stringify(meta, null, 2)}\n`);

  const prediction = {
    aviso: "Predicción de CodeChess. No la mires antes de etiquetar el caso: sesgaría la etiqueta.",
    move: { classification: c.move.classification, natures: c.move.natures },
    plies: c.move.plies.map((p) => ({
      file: p.filePath,
      symbol: p.symbol,
      classification: p.classification,
      natures: p.natures,
      loss: p.loss,
      rules: p.findings.map((f) => f.ruleId),
    })),
  };
  writeFileSync(join(dir, "prediction.json"), `${JSON.stringify(prediction, null, 2)}\n`);
  return dir;
}

export async function extractCandidates(
  root: string,
  range: { base: string; head: string },
  max: number,
  opts: ExtractOptions & Partial<CandidateLimits>,
): Promise<{ written: string[]; analyzed: number }> {
  const raw = await resolveGame(root, { kind: "range", ...range });
  const { game } = await analyzeGame(raw, {
    mode: "advisory",
    eslint: false,
    limits: { maxMovesPerGame: Number.MAX_SAFE_INTEGER },
  });
  const picked = pickCandidates(game.moves, max, { maxPlies: opts.maxPlies ?? 6, maxFiles: opts.maxFiles ?? 4 });
  const written: string[] = [];
  let id = opts.startId;
  for (const c of picked) written.push(await writeCandidate(raw.root, c, id++, opts));
  return { written, analyzed: game.moves.length };
}
