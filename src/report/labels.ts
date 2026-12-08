import pc from "picocolors";
import type { Classification, Game, MoveNature, Severity } from "../core/schema.js";

type Paint = (s: string) => string;

/** Cada etiqueta lleva símbolo y texto: no depende solo del color (RNF-10). */
export const CLASSIFICATION_LABEL: Record<Classification, { symbol: string; text: string; paint: Paint }> = {
  excellent: { symbol: "!", text: "EXCELENTE", paint: (s) => pc.bold(pc.green(s)) },
  good: { symbol: "✓", text: "BUENO", paint: pc.green },
  neutral: { symbol: "·", text: "NEUTRO", paint: pc.dim },
  dubious: { symbol: "?!", text: "DUDOSO", paint: pc.yellow },
  mistake: { symbol: "?", text: "ERROR", paint: pc.red },
  blunder: { symbol: "??", text: "GRAVE ERROR", paint: (s) => pc.bold(pc.red(s)) },
  unrated: { symbol: "–", text: "SIN EVALUAR", paint: pc.dim },
};

export const NATURE_LABEL: Record<MoveNature, string> = {
  feature: "Funcionalidad",
  corrective: "Correctivo",
  refactoring: "Refactorización",
  prophylactic: "Profiláctico",
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  info: "info",
  low: "baja",
  medium: "media",
  high: "alta",
  critical: "crítica",
};

export const VERDICT_LABEL: Record<Game["verdict"], { text: string; paint: Paint }> = {
  allow: { text: "SIN OBSERVACIONES", paint: (s) => pc.bold(pc.green(s)) },
  warn: { text: "REQUIERE REVISIÓN", paint: (s) => pc.bold(pc.yellow(s)) },
  block: { text: "BLOQUEADA", paint: (s) => pc.bold(pc.red(s)) },
};

export const GAP_LABEL = {
  none: "es la mejor jugada",
  minor: "brecha menor",
  significant: "brecha significativa",
  severe: "brecha grave",
} as const;

export function badge(c: Classification, width = 15): string {
  const l = CLASSIFICATION_LABEL[c];
  return l.paint(`${l.symbol.padStart(2)} ${l.text}`.padEnd(width));
}
