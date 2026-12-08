import ts from "typescript";
import type { RuleDefinition, RuleHit, TypeInfo } from "./types.js";
import { isFunctionBoundary, lineOf, lineText, nodeRange, snippet, startsOnChanged, touches, walk } from "./util.js";

// ---------------------------------------------------------------------------
// ROB-CATCH-001: catch vacío o que solo registra en consola
// ---------------------------------------------------------------------------

function isConsoleCall(st: ts.Statement): boolean {
  return (
    ts.isExpressionStatement(st) &&
    ts.isCallExpression(st.expression) &&
    ts.isPropertyAccessExpression(st.expression.expression) &&
    st.expression.expression.expression.getText() === "console"
  );
}

function swallows(block: ts.Block): "empty" | "console-only" | null {
  if (block.statements.length === 0) return "empty";
  return block.statements.every(isConsoleCall) ? "console-only" : null;
}

/**
 * ¿Se descarta el resultado de la llamada? (`p.catch(() => {})` o `await p.catch(...)`
 * como sentencia). Si se asigna, se devuelve o se pasa como argumento, suele ser
 * intencional: p. ej. `queue = result.catch(() => {})` mantiene viva una cola
 * mientras `result` se devuelve a quien llama con su error intacto.
 */
function resultDiscarded(call: ts.CallExpression): boolean {
  let node: ts.Node = call;
  while (ts.isAwaitExpression(node.parent) || ts.isParenthesizedExpression(node.parent) || ts.isVoidExpression(node.parent)) {
    node = node.parent;
  }
  return ts.isExpressionStatement(node.parent);
}

export const emptyCatch: RuleDefinition = {
  id: "ROB-CATCH-001",
  kind: "negative",
  title: "Error capturado y descartado",
  severity: "medium",
  confidence: 0.85,
  blocking: false,
  check(ctx) {
    const { sf } = ctx.source;
    const hits: RuleHit[] = [];
    walk(sf, (node) => {
      let block: ts.Block | undefined;
      let reported: ts.Node | undefined;
      if (ts.isCatchClause(node)) {
        block = node.block;
        reported = node;
      } else if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "catch" &&
        resultDiscarded(node)
      ) {
        const handler = node.arguments[0];
        if (handler && (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) && ts.isBlock(handler.body)) {
          block = handler.body;
          reported = handler;
        }
      }
      if (!block || !reported || !touches(reported, sf, ctx.changedLines)) return;
      const kind = swallows(block);
      if (!kind) return;
      hits.push({
        range: nodeRange(reported, sf),
        evidence: snippet(reported, sf),
        explanation:
          kind === "empty"
            ? "El error se captura y se descarta: el fallo desaparece sin dejar rastro y el código que sigue asume que todo salió bien."
            : "El error solo se imprime en consola y no se propaga: quien llama no se entera del fallo.",
        suggestion: "Registrar el error con contexto y relanzarlo, o manejarlo de forma explícita (reintento, valor por defecto documentado).",
      });
    });
    return hits;
  },
};

// ---------------------------------------------------------------------------
// ROB-FLOAT-001: promesa flotante
// ---------------------------------------------------------------------------

/** Verbos que suelen nombrar operaciones asíncronas (heurística sin tipos). */
const ASYNC_VERB =
  /^(send|save|fetch|load|upload|download|persist|publish|notify|sync|delete|remove|insert|update|create|write|post|put|patch|request|query|enqueue)[A-Z_]?/;

/** ¿El nombre viene de un import del archivo? */
function isImportedName(sf: ts.SourceFile, name: string): boolean {
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause) continue;
    const clause = st.importClause;
    if (clause.name?.text === name) return true;
    const bindings = clause.namedBindings;
    if (bindings && ts.isNamedImports(bindings) && bindings.elements.some((e) => e.name.text === name)) return true;
  }
  return false;
}

function isAsyncDeclaredInFile(sf: ts.SourceFile, name: string): boolean {
  let found = false;
  walk(sf, (n) => {
    if (found) return;
    const isAsync = (fn: ts.Node) =>
      ts.canHaveModifiers(fn) && (ts.getModifiers(fn) ?? []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
    if (ts.isFunctionDeclaration(n) && n.name?.text === name && isAsync(n)) found = true;
    if (ts.isVariableDeclaration(n) && n.name.getText(sf) === name && n.initializer && isAsync(n.initializer)) found = true;
  });
  return found;
}

function enclosingFunction(node: ts.Node): ts.Node | undefined {
  let cur = node.parent;
  while (cur && !isFunctionBoundary(cur)) cur = cur.parent;
  return cur;
}

function findSameNode(sf: ts.SourceFile, target: ts.Node): ts.Node | undefined {
  let found: ts.Node | undefined;
  walk(sf, (n) => {
    if (!found && n.pos === target.pos && n.end === target.end && n.kind === target.kind) found = n;
  });
  return found;
}

type PromiseVerdict = "promise" | "not-promise" | "unknown";

function typedVerdict(types: TypeInfo | null, path: string, call: ts.CallExpression): PromiseVerdict {
  const file = types?.forFile(path);
  if (!file) return "unknown";
  const twin = findSameNode(file.sourceFile, call);
  if (!twin) return "unknown";
  const type = file.checker.getTypeAtLocation(twin);
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return "unknown";
  const then = file.checker.getPropertyOfType(type, "then");
  return then ? "promise" : "not-promise";
}

export const floatingPromise: RuleDefinition = {
  id: "ROB-FLOAT-001",
  kind: "negative",
  title: "Promesa sin await ni manejo de error",
  severity: "medium",
  confidence: 0.85,
  blocking: false,
  check(ctx) {
    if (ctx.side !== "after") return [];
    const { sf } = ctx.source;
    const hits: RuleHit[] = [];
    const candidates: ts.CallExpression[] = [];

    walk(sf, (node) => {
      if (!ts.isExpressionStatement(node) || !ts.isCallExpression(node.expression)) return;
      if (!startsOnChanged(node, sf, ctx.changedLines)) return;
      const callee = node.expression.expression;
      if (ts.isPropertyAccessExpression(callee) && ["then", "catch", "finally"].includes(callee.name.text)) return;
      candidates.push(node.expression);
    });
    if (candidates.length === 0) return hits;

    const types = ctx.types();
    for (const call of candidates) {
      const verdict = typedVerdict(types, ctx.file.path, call);
      if (verdict === "not-promise") continue;

      let confidence: number | undefined;
      let basis: string;
      if (verdict === "promise") {
        basis = "El tipo de retorno es una promesa.";
      } else {
        // Sin tipos: solo identificadores simples (obj.metodo() da demasiados falsos positivos).
        const callee = call.expression;
        if (!ts.isIdentifier(callee)) continue;
        const fn = enclosingFunction(call);
        const inAsync =
          fn !== undefined &&
          ts.canHaveModifiers(fn) &&
          (ts.getModifiers(fn) ?? []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
        if (isAsyncDeclaredInFile(sf, callee.text)) {
          basis = `"${callee.text}" está declarada como async en este archivo.`;
        } else if (inAsync && ASYNC_VERB.test(callee.text) && isImportedName(sf, callee.text)) {
          basis = `Sin información de tipos; "${callee.text}" parece una operación asíncrona dentro de una función async.`;
          confidence = 0.6;
        } else {
          continue;
        }
      }

      const fn = enclosingFunction(call);
      const inAsyncFn =
        fn !== undefined &&
        ts.canHaveModifiers(fn) &&
        (ts.getModifiers(fn) ?? []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
      const line = lineOf(sf, call.getStart(sf));
      const original = lineText(ctx.source, line);
      const callStart = call.getStart(sf) - sf.getPositionOfLineAndCharacter(line - 1, 0);
      const fix =
        inAsyncFn && original.slice(callStart).startsWith(call.getText(sf).split("\n")[0]!)
          ? {
              description: "Esperar la promesa con `await` para que un fallo se propague a quien llama.",
              edits: [{ line, text: `${original.slice(0, callStart)}await ${original.slice(callStart)}` }],
            }
          : undefined;
      hits.push({
        ...(fix ? { fix } : {}),
        range: nodeRange(call, sf),
        evidence: `${snippet(call, sf, 1)}  — ${basis}`,
        explanation:
          "La promesa no se espera ni se maneja: si falla, el rechazo queda sin capturar (en Node termina el proceso) y quien llama no sabe si terminó.",
        suggestion:
          "Usar `await`, devolverla, o marcarla explícitamente como no esperada con `void promesa.catch(manejarError)`.",
        ...(confidence === undefined ? {} : { confidence }),
      });
    }
    return hits;
  },
};
