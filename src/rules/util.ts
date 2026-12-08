import ts from "typescript";
import type { LineRange } from "../core/schema.js";
import type { SourceView } from "./types.js";

const TEST_FILE = /(\.(test|spec)\.[cm]?[jt]sx?$)|((^|\/)(__tests__|tests?)\/)/;

export function isTestFile(path: string): boolean {
  return TEST_FILE.test(path);
}

export function lineOf(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

export function nodeRange(node: ts.Node, sf: ts.SourceFile): LineRange {
  return { startLine: lineOf(sf, node.getStart(sf)), endLine: lineOf(sf, node.getEnd()) };
}

/** ¿Alguna línea del nodo está entre las cambiadas? */
export function touches(node: ts.Node, sf: ts.SourceFile, changed: ReadonlySet<number>): boolean {
  const { startLine, endLine } = nodeRange(node, sf);
  for (let l = startLine; l <= endLine; l++) if (changed.has(l)) return true;
  return false;
}

/** ¿El nodo empieza en una línea cambiada? */
export function startsOnChanged(node: ts.Node, sf: ts.SourceFile, changed: ReadonlySet<number>): boolean {
  return changed.has(lineOf(sf, node.getStart(sf)));
}

export function walk(node: ts.Node, cb: (n: ts.Node) => void): void {
  cb(node);
  ts.forEachChild(node, (child) => walk(child, cb));
}

export function isFunctionBoundary(node: ts.Node): boolean {
  return ts.isFunctionLike(node) || ts.isClassStaticBlockDeclaration(node);
}

/** Primeras líneas del nodo, recortadas, para usar como evidencia. */
export function snippet(node: ts.Node, sf: ts.SourceFile, maxLines = 3): string {
  const text = node.getText(sf).split("\n");
  const shown = text.slice(0, maxLines).map((l) => l.trimEnd());
  return text.length > maxLines ? `${shown.join("\n")}\n…` : shown.join("\n");
}

export function lineText(view: SourceView, line: number): string {
  return view.lines[line - 1] ?? "";
}

/** ¿El nombre está exportado en el nivel superior del archivo? */
export function isExportedName(sf: ts.SourceFile, name: string): boolean {
  for (const st of sf.statements) {
    const exported =
      ts.canHaveModifiers(st) && (ts.getModifiers(st) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) {
      if (st.exportClause.elements.some((e) => (e.propertyName ?? e.name).getText(sf) === name)) return true;
    }
    if (ts.isExportAssignment(st) && st.expression.getText(sf) === name) return true;
    if (!exported) continue;
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && (st.name?.text ?? "default") === name) return true;
    if ((ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st)) && st.name.text === name) {
      return true;
    }
    if (ts.isVariableStatement(st) && st.declarationList.declarations.some((d) => d.name.getText(sf) === name)) return true;
  }
  return false;
}

export interface SourceComment {
  text: string;
  startLine: number;
  endLine: number;
}

const commentCache = new WeakMap<ts.SourceFile, SourceComment[]>();

/**
 * Comentarios reales del archivo (no texto dentro de strings), obtenidos de las
 * posiciones de trivia de cada nodo del AST.
 */
export function commentsOf(sf: ts.SourceFile): SourceComment[] {
  const cached = commentCache.get(sf);
  if (cached) return cached;
  const text = sf.getFullText();
  const ranges = new Map<number, ts.CommentRange>();
  const visit = (node: ts.Node) => {
    for (const r of ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []) ranges.set(r.pos, r);
    for (const r of ts.getTrailingCommentRanges(text, node.getEnd()) ?? []) ranges.set(r.pos, r);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  const out = [...ranges.values()]
    .sort((a, b) => a.pos - b.pos)
    .map((r) => ({ text: text.slice(r.pos, r.end), startLine: lineOf(sf, r.pos), endLine: lineOf(sf, r.end) }));
  commentCache.set(sf, out);
  return out;
}

/** Entropía de Shannon en bits por carácter. */
export function shannonEntropy(value: string): number {
  const freq = new Map<string, number>();
  for (const ch of value) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / value.length;
    h -= p * Math.log2(p);
  }
  return h;
}
