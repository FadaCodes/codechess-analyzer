import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { type AskIO, choose, confirm, isInteractive } from "./ask.js";

/** Entrada simulada con respuestas ya escritas; la salida se acumula en `written()`. */
function io(answers: string | null, tty = true): AskIO & { written: () => string } {
  const input = Object.assign(new PassThrough(), { isTTY: tty });
  const output = Object.assign(new PassThrough(), { isTTY: tty });
  let text = "";
  output.on("data", (c: Buffer) => (text += c.toString()));
  if (answers === null) input.end();
  else input.write(answers);
  return { input, output, written: () => text };
}

describe("isInteractive", () => {
  it("solo con terminal en la entrada y la salida", () => {
    expect(isInteractive(io("", true))).toBe(true);
    expect(isInteractive(io("", false))).toBe(false);
  });
});

describe("confirm", () => {
  it("Enter acepta el valor por defecto; s/n deciden", async () => {
    expect(await confirm("¿Seguir?", {}, io("\n"))).toBe(true);
    expect(await confirm("¿Quitar?", { defaultYes: false }, io("\n"))).toBe(false);
    expect(await confirm("¿Seguir?", {}, io("n\n"))).toBe(false);
    expect(await confirm("¿Quitar?", { defaultYes: false }, io("sí\n"))).toBe(true);
  });

  it("si la entrada se cierra sin respuesta, no decide por el usuario: es un no", async () => {
    expect(await confirm("¿Seguir?", {}, io(null))).toBe(false);
  });
});

describe("choose", () => {
  const options = [
    { label: "Claude Code", value: "claude" },
    { label: "Kiro", value: "kiro" },
  ];

  it("muestra la lista numerada y devuelve la opción elegida", async () => {
    const t = io("2\n");
    expect(await choose("¿Qué agente usas?", options, t)).toBe("kiro");
    expect(t.written()).toContain("1. Claude Code");
    expect(t.written()).toContain("2. Kiro");
  });

  it("Enter o una entrada cerrada cancelan; nunca elige por defecto", async () => {
    expect(await choose("¿Qué agente usas?", options, io("\n"))).toBeNull();
    expect(await choose("¿Qué agente usas?", options, io(null))).toBeNull();
  });
});
