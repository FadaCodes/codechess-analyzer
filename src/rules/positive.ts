import { dirname, join, normalize } from "node:path/posix";
import ts from "typescript";
import { countAnyOnLines } from "./quality.js";
import type { RuleDefinition, RuleHit } from "./types.js";
import { isExportedName, nodeRange, snippet, touches, walk } from "./util.js";

// ---------------------------------------------------------------------------
// PROPH-GUARD-001: cláusula de guarda que valida un parámetro
// ---------------------------------------------------------------------------

type FunctionWithBody = ts.FunctionLikeDeclaration & { body: ts.Block };

function outermostFunctionInRange(sf: ts.SourceFile, start: number, end: number): FunctionWithBody | undefined {
  let found: FunctionWithBody | undefined;
  walk(sf, (node) => {
    if (found || !ts.isFunctionLike(node)) return;
    const fn = node as ts.FunctionLikeDeclaration;
    if (!fn.body || !ts.isBlock(fn.body)) return;
    const r = nodeRange(fn, sf);
    if (r.startLine >= start && r.endLine <= end) found = fn as FunctionWithBody;
  });
  return found;
}

/** `null`, `undefined`, `false` o `void x`: retornos que señalan "entrada no válida". */
function isEmptyValue(expr: ts.Expression): boolean {
  return (
    expr.kind === ts.SyntaxKind.NullKeyword ||
    expr.kind === ts.SyntaxKind.FalseKeyword ||
    (ts.isIdentifier(expr) && expr.text === "undefined") ||
    ts.isVoidExpression(expr)
  );
}

/**
 * La rama corta la ejecución por entrada inválida: lanza, o retorna sin valor.
 * `return algo` con un valor real es un camino normal (p. ej. un valor por defecto), no una guarda.
 */
function exits(st: ts.Statement): boolean {
  if (ts.isThrowStatement(st)) return true;
  if (ts.isReturnStatement(st)) return !st.expression || isEmptyValue(st.expression);
  return ts.isBlock(st) && st.statements.length === 1 && exits(st.statements[0]!);
}

function parameterNames(fn: ts.FunctionLikeDeclaration): Set<string> {
  const names = new Set<string>();
  for (const p of fn.parameters) {
    walk(p.name, (n) => {
      if (ts.isIdentifier(n)) names.add(n.text);
    });
  }
  return names;
}

function mentionsAny(node: ts.Node, names: Set<string>): boolean {
  let hit = false;
  walk(node, (n) => {
    if (ts.isIdentifier(n) && names.has(n.text)) hit = true;
  });
  return hit;
}

export const guardClause: RuleDefinition = {
  id: "PROPH-GUARD-001",
  kind: "positive",
  title: "Cláusula de guarda que valida la entrada",
  severity: "info",
  confidence: 0.7,
  blocking: false,
  natures: ["prophylactic"],
  check(ctx) {
    const { ply, after } = ctx;
    if (ctx.side !== "after" || !after || !["function", "method"].includes(ply.symbolKind)) return [];
    const root = ply.symbol.split(".")[0]!;
    if (!isExportedName(after.sf, root)) return [];

    const fn = outermostFunctionInRange(after.sf, ply.range.startLine, ply.range.endLine);
    if (!fn) return [];
    const params = parameterNames(fn);
    if (params.size === 0) return [];

    const hits: RuleHit[] = [];
    for (const st of fn.body.statements) {
      if (ts.isVariableStatement(st)) continue;
      if (!ts.isIfStatement(st) || st.elseStatement || !exits(st.thenStatement)) break;
      if (mentionsAny(st.expression, params) && touches(st, after.sf, ctx.changedLines)) {
        hits.push({
          range: nodeRange(st, after.sf),
          evidence: snippet(st, after.sf, 2),
          explanation:
            "Se valida la entrada al inicio de la función y se corta la ejecución si no es válida: evita que datos inválidos lleguen más adentro.",
        });
      }
    }
    return hits;
  },
};

// ---------------------------------------------------------------------------
// PROPH-TEST-001: el movimiento incluye un test del código que modifica
// ---------------------------------------------------------------------------

const EXT = /\.[cm]?[jt]sx?$/;

function withoutExtension(path: string): string {
  return path.replace(EXT, "").replace(/\/index$/, "");
}

/**
 * Símbolos que el test importa de `target` (ruta sin extensión).
 * Con `import * as ns`, cuenta los `ns.X` usados. Solo importaciones ES estáticas:
 * con `require` o `import()` no se puede saber qué se usa, así que no dan crédito.
 */
function importedSymbols(sf: ts.SourceFile, testPath: string, target: string): Set<string> {
  const names = new Set<string>();
  const base = dirname(testPath);
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !ts.isStringLiteral(st.moduleSpecifier)) continue;
    const spec = st.moduleSpecifier.text;
    if (!spec.startsWith(".") || withoutExtension(normalize(join(base, spec))) !== target) continue;
    const clause = st.importClause;
    if (!clause) continue;
    if (clause.name) names.add("default");
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const el of bindings.elements) names.add((el.propertyName ?? el.name).getText(sf));
    } else if (bindings && ts.isNamespaceImport(bindings)) {
      const ns = bindings.name.text;
      walk(sf, (n) => {
        if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === ns) {
          names.add(n.name.text);
        }
      });
    }
  }
  return names;
}

export const testAccompanies: RuleDefinition = {
  id: "PROPH-TEST-001",
  kind: "positive",
  title: "El cambio viene acompañado de tests",
  severity: "info",
  confidence: 0.8,
  blocking: false,
  natures: ["prophylactic"],
  check(ctx) {
    const { ply, file, move } = ctx;
    if (ctx.side !== "after" || file.isTest || ply.addedLines.length === 0) return [];
    if (!["function", "method", "class", "variable"].includes(ply.symbolKind)) return [];
    const target = withoutExtension(file.path);
    const root = ply.symbol.split(".")[0]!;

    for (const other of move.files.values()) {
      if (!other.info.isTest || !other.after || other.addedLines.length === 0) continue;
      if (importedSymbols(other.after.sf, other.info.path, target).has(root)) {
        return [
          {
            range: ply.range,
            evidence: `${other.info.path} se modificó en el mismo movimiento e importa ${root} de ${file.path}.`,
            explanation: "El cambio llega con tests que ejercitan el código modificado, lo que reduce el riesgo de regresiones.",
          },
        ];
      }
    }
    return [];
  },
};

// ---------------------------------------------------------------------------
// REF-TYPES-001: elimina any o supresiones de tipo
// ---------------------------------------------------------------------------

export const removesAny: RuleDefinition = {
  id: "REF-TYPES-001",
  kind: "positive",
  title: "Elimina any o supresiones de errores de tipo",
  severity: "info",
  confidence: 0.85,
  blocking: false,
  natures: ["refactoring"],
  check(ctx) {
    const { ply, before, after } = ctx;
    if (ctx.side !== "after" || !ctx.file.isTypeScript || !before || !after) return [];
    const removed = countAnyOnLines(before.sf, new Set(ply.removedLines));
    if (removed === 0) return [];
    const added = countAnyOnLines(after.sf, new Set(ply.addedLines));
    if (added >= removed) return [];
    return [
      {
        range: ply.range,
        evidence: `Se eliminan ${removed} uso(s) de any o supresiones de tipo y se añaden ${added}.`,
        explanation: "El código recupera verificación de tipos: errores que antes pasaban desapercibidos ahora los detecta el compilador.",
      },
    ];
  },
};
