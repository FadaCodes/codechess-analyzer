/**
 * Construcción de jugadas (ADR-001): cada línea cambiada se asigna al símbolo
 * más pequeño del AST que la contiene; las líneas de un mismo símbolo forman
 * una jugada. Si no hay símbolo, la jugada es el bloque de líneas (fallback).
 */
import ts from "typescript";
import type { FileStatus, Hunk } from "../git/diff-parser.js";
import type { LineRange, Ply } from "../core/schema.js";

export type SymbolKind = Ply["symbolKind"];
export type RawPly = Pick<Ply, "id" | "filePath" | "symbol" | "symbolKind" | "range" | "addedLines" | "removedLines">;

export interface FileChange {
  filePath: string;
  status: FileStatus;
  before: string | null;
  after: string | null;
  hunks: Hunk[];
}

const SCRIPT_KINDS: Record<string, ts.ScriptKind> = {
  ".ts": ts.ScriptKind.TS,
  ".mts": ts.ScriptKind.TS,
  ".cts": ts.ScriptKind.TS,
  ".tsx": ts.ScriptKind.TSX,
  ".js": ts.ScriptKind.JS,
  ".mjs": ts.ScriptKind.JS,
  ".cjs": ts.ScriptKind.JS,
  ".jsx": ts.ScriptKind.JSX,
};

function extensionOf(path: string): string {
  const m = /\.[^./]+$/.exec(path);
  return m ? m[0].toLowerCase() : "";
}

/** ¿Es un archivo TS/JS que el MVP analiza? (excluye declaraciones .d.ts) */
export function isAnalyzable(path: string): boolean {
  return extensionOf(path) in SCRIPT_KINDS && !/\.d\.[mc]?ts$/.test(path);
}

interface Container {
  name: string;
  kind: SymbolKind;
  start: number;
  end: number;
  depth: number;
}

function isFunctionLike(node: ts.Node | undefined): boolean {
  return !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));
}

function propertyName(name: ts.PropertyName | ts.BindingName, sf: ts.SourceFile): string {
  return ts.isIdentifier(name) || ts.isPrivateIdentifier(name) ? name.text : name.getText(sf);
}

function describeCall(expr: ts.CallExpression, sf: ts.SourceFile): string {
  const callee = expr.expression.getText(sf);
  const first = expr.arguments[0];
  const label = first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) ? first.text : "";
  return `${callee}(${label})`;
}

/** Devuelve nombre y tipo si el nodo es un contenedor de jugada. */
function describeNode(node: ts.Node, sf: ts.SourceFile): { name: string; kind: SymbolKind } | null {
  const topLevel = ts.isSourceFile(node.parent) || ts.isModuleBlock(node.parent);

  if (ts.isFunctionDeclaration(node)) return { name: node.name?.text ?? "default", kind: "function" };
  if (ts.isClassDeclaration(node)) return { name: node.name?.text ?? "default", kind: "class" };
  if (ts.isMethodDeclaration(node)) return { name: propertyName(node.name, sf), kind: "method" };
  if (ts.isConstructorDeclaration(node)) return { name: "constructor", kind: "method" };
  if (ts.isGetAccessorDeclaration(node)) return { name: `get ${propertyName(node.name, sf)}`, kind: "method" };
  if (ts.isSetAccessorDeclaration(node)) return { name: `set ${propertyName(node.name, sf)}`, kind: "method" };
  if (ts.isPropertyDeclaration(node)) {
    return { name: propertyName(node.name, sf), kind: isFunctionLike(node.initializer) ? "method" : "property" };
  }
  if (ts.isInterfaceDeclaration(node)) return { name: node.name.text, kind: "interface" };
  if (ts.isTypeAliasDeclaration(node)) return { name: node.name.text, kind: "type" };
  if (ts.isEnumDeclaration(node)) return { name: node.name.text, kind: "enum" };
  if (ts.isModuleDeclaration(node)) return { name: node.name.getText(sf), kind: "statement" };

  if (!topLevel) return null;

  if (ts.isVariableStatement(node)) {
    const decls = node.declarationList.declarations;
    const name = decls.map((d) => propertyName(d.name, sf)).join(", ");
    const only = decls.length === 1 ? decls[0] : undefined;
    const kind: SymbolKind = isFunctionLike(only?.initializer)
      ? "function"
      : only?.initializer && ts.isClassExpression(only.initializer)
        ? "class"
        : "variable";
    return { name, kind };
  }
  if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node)) return { name: "imports", kind: "statement" };
  if (ts.isExportDeclaration(node)) return { name: "exports", kind: "statement" };
  if (ts.isExportAssignment(node)) return { name: "default", kind: "variable" };
  if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)) {
    return { name: describeCall(node.expression, sf), kind: "statement" };
  }
  return null;
}

function collectContainers(source: string, filePath: string): Container[] {
  const sf = parseSource(source, filePath);
  const lineOf = (pos: number) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const out: Container[] = [];

  const visit = (node: ts.Node, qualifier: string[], depth: number) => {
    const info = describeNode(node, sf);
    let next = qualifier;
    if (info) {
      next = [...qualifier, info.name];
      out.push({
        name: next.join("."),
        kind: info.kind,
        start: lineOf(node.getStart(sf, true)),
        end: lineOf(node.getEnd()),
        depth,
      });
    }
    ts.forEachChild(node, (child) => visit(child, next, depth + 1));
  };
  ts.forEachChild(sf, (child) => visit(child, [], 0));
  return out;
}

/** Nombres calificados de todos los símbolos del archivo (p. ej. "UserService.save"). */
export function symbolNames(source: string, filePath: string): Set<string> {
  return new Set(collectContainers(source, filePath).map((c) => c.name));
}

/** Rango de líneas de cada símbolo calificado (si un nombre se repite, se unen los rangos). */
export function symbolRanges(source: string, filePath: string): Map<string, LineRange> {
  const out = new Map<string, LineRange>();
  for (const c of collectContainers(source, filePath)) {
    const prev = out.get(c.name);
    out.set(c.name, prev ? mergeRange(prev, { startLine: c.start, endLine: c.end }) : { startLine: c.start, endLine: c.end });
  }
  return out;
}

/** Parsea un archivo TS/JS con el ScriptKind que corresponde a su extensión. */
export function parseSource(source: string, filePath: string): ts.SourceFile {
  const kind = SCRIPT_KINDS[extensionOf(filePath)] ?? ts.ScriptKind.TS;
  return ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, kind);
}

/** ¿Es TS o TSX (con anotaciones de tipo)? */
export function isTypeScriptPath(filePath: string): boolean {
  const kind = SCRIPT_KINDS[extensionOf(filePath)];
  return kind === ts.ScriptKind.TS || kind === ts.ScriptKind.TSX;
}

/** Contenedor más pequeño (y más profundo en caso de empate) que incluye la línea. */
function innermost(containers: Container[], line: number): Container | undefined {
  let best: Container | undefined;
  for (const c of containers) {
    if (line < c.start || line > c.end) continue;
    if (!best) {
      best = c;
      continue;
    }
    const span = c.end - c.start;
    const bestSpan = best.end - best.start;
    if (span < bestSpan || (span === bestSpan && c.depth > best.depth)) best = c;
  }
  return best;
}

function isBlank(lines: string[], lineNo: number): boolean {
  return (lines[lineNo - 1] ?? "").trim() === "";
}

/** Agrupa números de línea consecutivos en rangos. */
function toRanges(lines: number[]): LineRange[] {
  const sorted = [...new Set(lines)].sort((a, b) => a - b);
  const ranges: LineRange[] = [];
  for (const n of sorted) {
    const last = ranges.at(-1);
    if (last && n === last.endLine + 1) last.endLine = n;
    else ranges.push({ startLine: n, endLine: n });
  }
  return ranges;
}

interface Bucket {
  symbol: string;
  kind: SymbolKind;
  afterRange?: LineRange;
  beforeRange?: LineRange;
  added: number[];
  removed: number[];
}

export function buildPlies(change: FileChange): RawPly[] {
  const { filePath } = change;
  const added = change.hunks.flatMap((h) => h.addedLines);
  const removed = change.hunks.flatMap((h) => h.removedLines);

  if (change.status === "deleted") {
    const total = change.before === null ? Math.max(1, ...removed) : change.before.split("\n").length;
    return [
      {
        id: `${filePath}#<archivo eliminado>`,
        filePath,
        symbol: "<archivo eliminado>",
        symbolKind: "file-deleted",
        range: { startLine: 1, endLine: Math.max(1, total) },
        addedLines: [],
        removedLines: removed,
      },
    ];
  }

  const afterLines = change.after?.split("\n") ?? [];
  const beforeLines = change.before?.split("\n") ?? [];
  const afterContainers = change.after === null ? [] : collectContainers(change.after, filePath);
  const beforeContainers = change.before === null ? [] : collectContainers(change.before, filePath);

  const buckets = new Map<string, Bucket>();
  const unmappedAdded: number[] = [];
  const unmappedRemoved: number[] = [];

  const bucketFor = (c: Container): Bucket => {
    let b = buckets.get(c.name);
    if (!b) {
      b = { symbol: c.name, kind: c.kind, added: [], removed: [] };
      buckets.set(c.name, b);
    }
    return b;
  };

  for (const line of added) {
    if (isBlank(afterLines, line)) continue;
    const c = innermost(afterContainers, line);
    if (!c) {
      unmappedAdded.push(line);
      continue;
    }
    const b = bucketFor(c);
    b.kind = c.kind;
    b.added.push(line);
    b.afterRange = mergeRange(b.afterRange, { startLine: c.start, endLine: c.end });
  }

  for (const line of removed) {
    if (isBlank(beforeLines, line)) continue;
    const c = innermost(beforeContainers, line);
    if (!c) {
      unmappedRemoved.push(line);
      continue;
    }
    const b = bucketFor(c);
    b.removed.push(line);
    b.beforeRange = mergeRange(b.beforeRange, { startLine: c.start, endLine: c.end });
  }

  // Un símbolo con solo líneas eliminadas que sigue existiendo: su rango es el del archivo nuevo.
  for (const b of buckets.values()) {
    if (!b.afterRange) {
      const stillThere = afterContainers.find((c) => c.name === b.symbol);
      if (stillThere) b.afterRange = { startLine: stillThere.start, endLine: stillThere.end };
    }
  }

  const plies: RawPly[] = [...buckets.values()].map((b) => ({
    id: `${filePath}#${b.symbol}`,
    filePath,
    symbol: b.symbol,
    symbolKind: b.kind,
    range: b.afterRange ?? b.beforeRange!,
    addedLines: b.added,
    removedLines: b.removed,
  }));

  for (const r of toRanges(unmappedAdded)) {
    const symbol = `<líneas ${r.startLine}-${r.endLine}>`;
    plies.push({
      id: `${filePath}#${symbol}`,
      filePath,
      symbol,
      symbolKind: "hunk",
      range: r,
      addedLines: added.filter((l) => l >= r.startLine && l <= r.endLine),
      removedLines: [],
    });
  }
  for (const r of toRanges(unmappedRemoved)) {
    const symbol = `<eliminadas ${r.startLine}-${r.endLine}>`;
    plies.push({
      id: `${filePath}#${symbol}`,
      filePath,
      symbol,
      symbolKind: "hunk",
      range: r,
      addedLines: [],
      removedLines: removed.filter((l) => l >= r.startLine && l <= r.endLine),
    });
  }

  return plies.sort((a, b) => a.range.startLine - b.range.startLine || a.symbol.localeCompare(b.symbol));
}

function mergeRange(a: LineRange | undefined, b: LineRange): LineRange {
  if (!a) return { ...b };
  return { startLine: Math.min(a.startLine, b.startLine), endLine: Math.max(a.endLine, b.endLine) };
}
