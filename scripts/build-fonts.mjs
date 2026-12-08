#!/usr/bin/env node
/**
 * Genera las fuentes del reporte HTML (ver docs/GUIA_DE_DISENO.md).
 *
 * Toma las fuentes variables de la landing (Inter, JetBrains Mono, Playfair Display
 * italic), las recorta a latín y a los pesos que usa el reporte, y escribe
 * src/report/html/fonts.ts con cada una en WOFF2 base64. El resultado se versiona: este
 * script solo se vuelve a ejecutar si cambian las fuentes o los caracteres.
 *
 *   node scripts/build-fonts.mjs ../codechess-analyzer-landing/fonts-src
 */
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import subsetFont from "subset-font";

const src = resolve(process.argv[2] ?? "../codechess-analyzer-landing/fonts-src");

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i)).join("");
// Latín básico + Latín-1 (español, portugués, francés…) + la tipografía que usa el reporte.
const LATIN = range(0x20, 0x7e) + range(0xa0, 0xff) + "–—‘’‚“”„•…‹›€−→←↑↓⋯✓✗·×";

const FONTS = [
  // Texto y títulos: 400 a 700 bastan para el reporte.
  { name: "INTER", file: "inter-variable.ttf", text: LATIN, axes: { wght: { min: 400, max: 700 }, opsz: 14 } },
  // Código, números y etiquetas.
  { name: "JETBRAINS_MONO", file: "jetbrains-mono-variable.ttf", text: LATIN, axes: { wght: { min: 400, max: 700 } } },
  // Solo el acento de la marca ("code*chess*").
  { name: "PLAYFAIR_ITALIC", file: "playfair-display-italic-variable.ttf", text: range(0x41, 0x5a) + range(0x61, 0x7a), axes: { wght: 400 } },
];

let out = `/**
 * Fuentes del reporte HTML en WOFF2 (base64), recortadas a latín.
 * Generado por scripts/build-fonts.mjs: no editar a mano.
 * Inter, JetBrains Mono y Playfair Display: SIL Open Font License 1.1 (fonts/OFL-*.txt).
 */
`;
let total = 0;
for (const f of FONTS) {
  const woff2 = await subsetFont(readFileSync(join(src, f.file)), f.text, { targetFormat: "woff2", variationAxes: f.axes });
  total += woff2.length;
  console.log(`${f.file}: ${(woff2.length / 1024).toFixed(1)} KB`);
  out += `export const ${f.name}_WOFF2 = "${woff2.toString("base64")}";\n`;
}
writeFileSync(resolve("src/report/html/fonts.ts"), out);
for (const ofl of ["OFL-inter.txt", "OFL-jetbrains-mono.txt", "OFL-playfair-display.txt"]) {
  copyFileSync(join(src, ofl), resolve("fonts", ofl));
}
console.log(`Total: ${(total / 1024).toFixed(1)} KB (≈ ${((total * 4) / 3 / 1024).toFixed(0)} KB en base64)`);
