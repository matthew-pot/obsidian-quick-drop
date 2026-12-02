// Obsidian のコミュニティレビューと同じ規則（eslint-plugin-obsidianmd の recommended）を手元で当てる。
// プロジェクトのルートで `npm run lint` として実行する（package.json・manifest.json も検査の対象になる）。
import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  globalIgnores(["node_modules", "dist", "main.js", "coverage"]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ["eslint.config.mjs", "esbuild.config.mjs", "vitest.config.ts", "scripts/*.mjs"],
        },
      },
    },
  },
  {
    // コミュニティの Scorecard が警告する規則。recommended には入っていないので、ここで足す
    files: ["**/*.ts"],
    rules: {
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/no-floating-promises": "error",
    },
  },
  {
    // moment は開発時の型（obsidian の型定義が読む）と試験用の模型のためだけに入れている。
    // プラグイン本体は Obsidian 同梱のものを src/time.ts から使い、main.js には入らない。
    files: ["package.json"],
    rules: {
      "depend/ban-dependencies": ["error", { presets: ["native", "microutilities", "preferred"], allowed: ["moment"] }],
    },
  },
  {
    // 試験用の模型は、Obsidian の moment の代わりを本物の moment で用意する
    files: ["tests/obsidian-mock.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": "off",
    },
  },
]);
