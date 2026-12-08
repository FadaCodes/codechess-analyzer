import { defineConfig } from "vitest/config";

// E2E: ejecuta el binario compilado (dist/cli.js) como lo haría un usuario. Requiere `npm run build`.
export default defineConfig({
  test: {
    include: ["test/**/*.e2e.test.ts"],
    testTimeout: 60_000,
  },
});
