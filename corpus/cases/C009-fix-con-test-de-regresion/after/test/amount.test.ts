import { describe, expect, it } from "vitest";
import { parseAmount } from "../src/amount";

describe("parseAmount", () => {
  it("convierte a centavos", () => {
    expect(parseAmount("12,50")).toBe(1250);
  });

  it("rechaza cadenas vacías en lugar de devolver NaN", () => {
    expect(() => parseAmount("  ")).toThrow(RangeError);
  });

  it("rechaza texto no numérico", () => {
    expect(() => parseAmount("12abc")).toThrow(RangeError);
  });
});
