import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    cli: "src/cli/index.ts",
  },
  format: ["esm"],
  target: "node22",
  platform: "node",
  dts: { entry: { index: "src/index.ts" } },
  // Sin sourcemaps en el paquete: npx descarga todo en cada primera ejecución y los .map
  // (más de la mitad del tamaño) no sirven sin src/, que no se publica.
  sourcemap: false,
  clean: true,
  // typescript es pesado y se resuelve en tiempo de ejecución desde node_modules.
  external: ["typescript"],
});
