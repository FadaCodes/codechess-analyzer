import { describe, expect, it } from "vitest";
import { total } from "../src/cart";

describe("total", () => {
  it("suma los items", () => {
    expect(total([{ price: 100, qty: 2 }])).toBe(200);
  });

  it.only("devuelve 0 para un carrito vacío", () => {
    expect(total([])).toBe(0);
  });
});
