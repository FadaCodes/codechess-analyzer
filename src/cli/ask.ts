/**
 * Preguntas en la terminal (ADR-010: la CLI pregunta antes de instalar, nunca decide sola).
 * Sin dependencias: `node:readline/promises`. Los streams se inyectan en los tests.
 */
import { createInterface } from "node:readline/promises";

export interface AskIO {
  input: NodeJS.ReadableStream & { isTTY?: boolean };
  output: NodeJS.WritableStream & { isTTY?: boolean };
}

const defaultIO = (): AskIO => ({ input: process.stdin, output: process.stdout });

/** Solo se pregunta si hay una persona al otro lado (terminal en ambos extremos). */
export function isInteractive(io: AskIO = defaultIO()): boolean {
  return Boolean(io.input.isTTY && io.output.isTTY);
}

/** Lee una línea; null si la entrada se cierra antes de responder. */
async function ask(question: string, io: AskIO): Promise<string | null> {
  const rl = createInterface({ input: io.input, output: io.output, terminal: false });
  const closed = new Promise<null>((resolve) => rl.once("close", () => resolve(null)));
  try {
    return await Promise.race([rl.question(question), closed]);
  } catch {
    return null;
  } finally {
    rl.close();
  }
}

/** Sí/no. Enter acepta el valor por defecto; una entrada cerrada cuenta como "no". */
export async function confirm(question: string, opts: { defaultYes?: boolean } = {}, io: AskIO = defaultIO()): Promise<boolean> {
  const defaultYes = opts.defaultYes ?? true;
  const answer = await ask(`${question} ${defaultYes ? "(S/n)" : "(s/N)"} `, io);
  if (answer === null) return false;
  const a = answer.trim().toLowerCase();
  if (a === "") return defaultYes;
  return a === "s" || a === "si" || a === "sí" || a === "y" || a === "yes";
}

/** Lista numerada; repite la pregunta ante una respuesta inválida. null si se cancela. */
export async function choose<T>(
  question: string,
  options: ReadonlyArray<{ label: string; value: T }>,
  io: AskIO = defaultIO(),
): Promise<T | null> {
  io.output.write(`${question}\n`);
  options.forEach((o, i) => io.output.write(`  ${i + 1}. ${o.label}\n`));
  for (let attempt = 0; attempt < 3; attempt++) {
    const answer = await ask(`Elige 1-${options.length} (Enter para cancelar): `, io);
    if (answer === null || answer.trim() === "") return null;
    const n = Number(answer.trim());
    const picked = Number.isInteger(n) ? options[n - 1] : undefined;
    if (picked) return picked.value;
    io.output.write(`  "${answer.trim()}" no es una opción.\n`);
  }
  return null;
}
