import ts from "typescript";
import type { RuleDefinition, RuleHit } from "./types.js";
import { commentsOf, isFunctionBoundary, lineOf, lineText, nodeRange, snippet, startsOnChanged, walk } from "./util.js";

// ---------------------------------------------------------------------------
// PERF-AWAIT-001: await dentro de un bucle
// ---------------------------------------------------------------------------

function enclosingLoop(node: ts.Node): ts.IterationStatement | undefined {
  let cur = node.parent;
  while (cur && !isFunctionBoundary(cur)) {
    if (ts.isIterationStatement(cur, false)) return cur;
    cur = cur.parent;
  }
  return undefined;
}

export const awaitInLoop: RuleDefinition = {
  id: "PERF-AWAIT-001",
  kind: "negative",
  title: "await dentro de un bucle",
  severity: "low",
  confidence: 0.6,
  blocking: false,
  check(ctx) {
    // En tests, recorrer casos de forma secuencial es lo habitual (y a veces necesario por el orden).
    if (ctx.file.isTest) return [];
    const { sf } = ctx.source;
    const hits: RuleHit[] = [];
    const reportedLines = new Set<number>();
    walk(sf, (node) => {
      if (!ts.isAwaitExpression(node) || !startsOnChanged(node, sf, ctx.changedLines)) return;
      const loop = enclosingLoop(node);
      // `for await` recorre un flujo asíncrono a propósito.
      if (!loop || (ts.isForOfStatement(loop) && loop.awaitModifier)) return;
      // Un solo hallazgo por línea (p. ej. `await (await x).y()`).
      const line = lineOf(sf, node.getStart(sf));
      if (reportedLines.has(line)) return;
      reportedLines.add(line);
      hits.push({
        range: nodeRange(node, sf),
        evidence: snippet(node, sf, 1),
        explanation:
          "Cada iteración espera a que termine la anterior: el tiempo total crece linealmente con el número de elementos.",
        suggestion:
          "Si las iteraciones son independientes, usar Promise.all o una concurrencia limitada (p. ej. p-limit), considerando el orden y los límites del servicio.",
      });
    });
    return hits;
  },
};

// ---------------------------------------------------------------------------
// TYPE-ANY-001: any explícito o supresión de errores de tipo
// ---------------------------------------------------------------------------

const TS_SUPPRESSION = /^\/\/\s*@ts-(ignore|nocheck)\b|^\/\/\s*@ts-expect-error\s*$/;

/** Comentarios `@ts-ignore`, `@ts-nocheck` o `@ts-expect-error` sin motivo en las líneas dadas. */
function tsSuppressions(sf: ts.SourceFile, lines: ReadonlySet<number>) {
  return commentsOf(sf).filter((c) => lines.has(c.startLine) && TS_SUPPRESSION.test(c.text.trim()));
}

export function countAnyOnLines(sf: ts.SourceFile, lines: ReadonlySet<number>): number {
  let n = 0;
  walk(sf, (node) => {
    if (node.kind === ts.SyntaxKind.AnyKeyword && startsOnChanged(node, sf, lines)) n++;
  });
  return n + tsSuppressions(sf, lines).length;
}

export const explicitAny: RuleDefinition = {
  id: "TYPE-ANY-001",
  kind: "negative",
  title: "any explícito o supresión de errores de tipo",
  severity: "low",
  confidence: 0.95,
  blocking: false,
  check(ctx) {
    if (!ctx.file.isTypeScript) return [];
    const { sf } = ctx.source;
    const hits: RuleHit[] = [];
    walk(sf, (node) => {
      if (node.kind !== ts.SyntaxKind.AnyKeyword || !startsOnChanged(node, sf, ctx.changedLines)) return;
      const context = node.parent && ts.isAsExpression(node.parent) ? node.parent : node.parent ?? node;
      hits.push({
        range: nodeRange(node, sf),
        evidence: snippet(context, sf, 1),
        explanation: "`any` desactiva la verificación de tipos en este punto y en todo lo que derive de él.",
        suggestion: "Usar un tipo concreto, un genérico o `unknown` con una validación antes de usar el valor.",
      });
    });
    for (const c of tsSuppressions(sf, ctx.changedLines)) {
      hits.push({
        range: { startLine: c.startLine, endLine: c.startLine },
        evidence: c.text.trim(),
        explanation: "La directiva oculta errores de tipo sin explicar por qué es seguro hacerlo.",
        suggestion: "Corregir el error de tipo, o usar `// @ts-expect-error <motivo>` para dejar constancia.",
      });
    }
    return hits;
  },
};

// ---------------------------------------------------------------------------
// DEBUG-001: console.log / debugger olvidados
// ---------------------------------------------------------------------------

const NON_PRODUCTION_PATH = /(^|\/)(scripts?|bin|cli|examples?|tools)\//;
const DEBUG_METHODS = new Set(["log", "debug", "trace", "dir"]);

export const debugLeftover: RuleDefinition = {
  id: "DEBUG-001",
  kind: "negative",
  title: "console.log o debugger añadidos",
  severity: "low",
  confidence: 0.9,
  blocking: false,
  check(ctx) {
    if (ctx.file.isTest || NON_PRODUCTION_PATH.test(ctx.file.path)) return [];
    const { sf } = ctx.source;
    const hits: RuleHit[] = [];
    walk(sf, (node) => {
      if (!startsOnChanged(node, sf, ctx.changedLines)) return;
      const isDebugger = node.kind === ts.SyntaxKind.DebuggerStatement;
      const isConsole =
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.expression.getText(sf) === "console" &&
        DEBUG_METHODS.has(node.expression.name.text);
      if (!isDebugger && !isConsole) return;
      // Arreglo seguro solo si la sentencia ocupa sola su línea.
      const statement = isConsole && ts.isExpressionStatement(node.parent) ? node.parent : node;
      const range = nodeRange(statement, sf);
      const alone =
        range.startLine === range.endLine &&
        lineText(ctx.source, range.startLine).trim() === statement.getText(sf).trim();
      hits.push({
        ...(alone
          ? { fix: { description: "Quitar la línea de depuración.", edits: [{ line: range.startLine, text: null }] } }
          : {}),
        range: nodeRange(node, sf),
        evidence: snippet(node, sf, 1),
        explanation: isDebugger
          ? "`debugger` detiene la ejecución cuando hay herramientas de depuración abiertas."
          : "Salida de depuración en código de producción: ensucia los logs y puede exponer datos.",
        suggestion: isDebugger ? "Quitar la sentencia." : "Quitarla, o usar el logger del proyecto con el nivel adecuado.",
      });
    });
    return hits;
  },
};

// ---------------------------------------------------------------------------
// TEST-ONLY-001: .only en tests
// ---------------------------------------------------------------------------

const ONLY_CALLEES = new Set(["it.only", "test.only", "describe.only", "context.only", "fit", "fdescribe"]);

export const testOnly: RuleDefinition = {
  id: "TEST-ONLY-001",
  kind: "negative",
  title: ".only en un test",
  severity: "high",
  confidence: 0.95,
  blocking: false,
  check(ctx) {
    if (!ctx.file.isTest) return [];
    const { sf } = ctx.source;
    const hits: RuleHit[] = [];
    walk(sf, (node) => {
      if (!ts.isCallExpression(node) || !startsOnChanged(node, sf, ctx.changedLines)) return;
      const callee = node.expression.getText(sf);
      if (!ONLY_CALLEES.has(callee)) return;
      const line = lineOf(sf, node.expression.getStart(sf));
      const original = lineText(ctx.source, line);
      const replaced = callee.endsWith(".only")
        ? original.replace(callee, callee.slice(0, -".only".length))
        : original.replace(callee, callee === "fit" ? "it" : "describe");
      hits.push({
        ...(replaced !== original
          ? { fix: { description: `Quitar \`.only\` para que se ejecute toda la suite.`, edits: [{ line, text: replaced }] } }
          : {}),
        range: { startLine: nodeRange(node, sf).startLine, endLine: nodeRange(node, sf).startLine },
        evidence: snippet(node, sf, 1),
        explanation: `\`${callee}\` hace que el runner ejecute solo este test y omita el resto de la suite, también en CI.`,
        suggestion: `Quitar \`.only\` antes de hacer commit.`,
      });
    });
    return hits;
  },
};
