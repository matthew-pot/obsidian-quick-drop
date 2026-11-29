import { defineConfig } from "vitest/config";
import { fileURLToPath } from "url";

export default defineConfig({
  resolve: {
    // 型しか持たない obsidian パッケージを、試験用の模型に差し替える
    alias: { obsidian: fileURLToPath(new URL("./tests/obsidian-mock.ts", import.meta.url)) },
  },
  define: { __QD_DEV__: "false" },
  test: { include: ["tests/**/*.test.ts"] },
});
