import ts from "typescript";
import type { RuleDefinition, RuleHit } from "./types.js";
import { lineOf, lineText, shannonEntropy, startsOnChanged, walk } from "./util.js";

interface SecretPattern {
  name: string;
  regex: RegExp;
}

/** Formatos de credenciales con prefijo reconocible (ADR-003). */
export const KNOWN_SECRET_PATTERNS: SecretPattern[] = [
  { name: "clave de acceso de AWS", regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: "token de GitHub", regex: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/ },
  { name: "API key de Anthropic", regex: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { name: "API key de OpenAI", regex: /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}|\bsk-[A-Za-z0-9]{48}\b/ },
  { name: "clave de Stripe", regex: /\b[rs]k_live_[A-Za-z0-9]{20,}\b/ },
  { name: "token de Slack", regex: /\bxox[abposr]-[A-Za-z0-9-]{10,}/ },
  { name: "API key de Google", regex: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/ },
  { name: "token de npm", regex: /\bnpm_[A-Za-z0-9]{36}\b/ },
  { name: "token de GitLab", regex: /\bglpat-[A-Za-z0-9_-]{20,}/ },
  { name: "API key de SendGrid", regex: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/ },
  { name: "clave privada", regex: /-----BEGIN (?:[A-Z0-9]+ )?PRIVATE KEY-----/ },
];

/** Muestra solo el inicio del secreto: el reporte nunca debe repetirlo completo. */
export function maskSecret(value: string): string {
  if (value.startsWith("-----BEGIN")) return value.replace(/-----$/, "") + "-----";
  return `${value.slice(0, 4)}${"•".repeat(8)} (${value.length} caracteres)`;
}

export const secretKnownFormat: RuleDefinition = {
  id: "SEC-SECRET-001",
  kind: "negative",
  title: "Credencial con formato conocido en el código",
  severity: "critical",
  confidence: 0.95,
  blocking: true,
  check(ctx) {
    const hits: RuleHit[] = [];
    for (const line of [...ctx.changedLines].sort((a, b) => a - b)) {
      const text = lineText(ctx.source, line);
      for (const p of KNOWN_SECRET_PATTERNS) {
        const m = p.regex.exec(text);
        if (!m) continue;
        hits.push({
          range: { startLine: line, endLine: line },
          evidence: `Línea ${line}: ${p.name} ${maskSecret(m[0])}`,
          explanation: `Se añadió una ${p.name} en el código fuente. Cualquiera con acceso al repositorio (o a su historial) puede usarla.`,
          suggestion:
            "Quitarla del código, revocarla y leerla desde una variable de entorno o un gestor de secretos. Si ya se subió, eliminarla del historial no basta: hay que rotarla.",
        });
        break;
      }
    }
    return hits;
  },
};

const SECRET_NAME = /(password|passwd|pwd|secret|token|api_?key|access_?key|private_?key|client_?secret|auth)/i;
const MIN_LENGTH = 12;
const MIN_ENTROPY = 3.5;

function assignedName(node: ts.Node, sf: ts.SourceFile): string | null {
  const parent = node.parent;
  if (ts.isPropertyAssignment(parent) && parent.initializer === node) return parent.name.getText(sf);
  if (ts.isVariableDeclaration(parent) && parent.initializer === node) return parent.name.getText(sf);
  if (ts.isPropertyDeclaration(parent) && parent.initializer === node) return parent.name.getText(sf);
  if (ts.isBinaryExpression(parent) && parent.right === node && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return parent.left.getText(sf);
  }
  return null;
}

export const secretHighEntropy: RuleDefinition = {
  id: "SEC-SECRET-002",
  kind: "negative",
  title: "Valor de alta entropía asignado a un nombre de credencial",
  severity: "high",
  confidence: 0.6,
  blocking: false,
  check(ctx) {
    const { sf } = ctx.source;
    const hits: RuleHit[] = [];
    walk(sf, (node) => {
      if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node)) return;
      if (!startsOnChanged(node, sf, ctx.changedLines)) return;
      const value = node.text;
      if (value.length < MIN_LENGTH || /\s/.test(value)) return;
      const name = assignedName(node, sf);
      if (!name || !SECRET_NAME.test(name)) return;
      const line = lineOf(sf, node.getStart(sf));
      // Si ya es un formato conocido, SEC-SECRET-001 lo reporta con más confianza.
      if (KNOWN_SECRET_PATTERNS.some((p) => p.regex.test(value))) return;
      const entropy = shannonEntropy(value);
      if (entropy < MIN_ENTROPY) return;
      hits.push({
        range: { startLine: line, endLine: line },
        evidence: `Línea ${line}: ${name} = ${maskSecret(value)} (entropía ${entropy.toFixed(1)} bits/carácter)`,
        explanation: `El valor asignado a "${name}" parece una credencial real: es largo y aleatorio.`,
        suggestion: "Si es una credencial, moverla a una variable de entorno. Si es un valor de prueba, usar uno evidentemente falso.",
      });
    });
    return hits;
  },
};
