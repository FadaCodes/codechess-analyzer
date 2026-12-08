/**
 * Texto seguro para la terminal.
 *
 * Lo que se imprime viene del repositorio (mensajes de commit, rutas, código) o de la IA:
 * una secuencia de escape ANSI/OSC ahí podría ocultar líneas, falsear la salida, crear
 * enlaces o, en algunas terminales, escribir en el portapapeles. Se quitan los caracteres
 * de control (salvo salto de línea y tabulación) y los de control bidireccional.
 */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‪-‮⁦-⁩]/g;

export function terminalSafe(text: string): string {
  return text.replace(CONTROL, "");
}

/** Copia profunda con todos los textos limpios (para objetos que solo contienen datos JSON). */
export function terminalSafeDeep<T>(value: T): T {
  if (typeof value === "string") return terminalSafe(value) as T;
  if (Array.isArray(value)) return value.map((v) => terminalSafeDeep(v)) as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, terminalSafeDeep(v)])) as T;
  }
  return value;
}
