/**
 * Impacto de un hallazgo: alcance de sus consecuencias (ADR-002, decisión 3).
 */
import type { RawPly } from "../plies/build-plies.js";
import type { SourceView } from "../rules/types.js";
import { isExportedName } from "../rules/util.js";

const SENSITIVE = /(auth|login|password|credential|secret|token|session|payment|billing|crypto)/i;
const ENTRY_FILE = /(^|\/)index\.[cm]?[jt]sx?$/;

export function impactOf(ruleId: string | undefined, filePath: string, ply: RawPly, view: SourceView | null): number {
  if (ruleId?.startsWith("SEC-") || SENSITIVE.test(filePath) || SENSITIVE.test(ply.symbol)) return 1.0;
  const root = ply.symbol.split(".")[0]!;
  const exported = view !== null && isExportedName(view.sf, root);
  if (exported && ENTRY_FILE.test(filePath)) return 0.8;
  if (exported) return 0.5;
  return 0.2;
}
