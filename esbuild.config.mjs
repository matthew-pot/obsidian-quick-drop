import esbuild from "esbuild";
import process from "process";

const prod = process.argv[2] === "production";
// "once"：開発版を1回だけビルドして終わる（実機検証用の配布物を作るとき）
const once = prod || process.argv[2] === "once";

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", "@codemirror/*"],
  format: "cjs",
  target: "es2022",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  define: {
    __QD_DEV__: JSON.stringify(!prod),
  },
  outfile: "main.js",
  minify: prod,
});

if (once) {
  await context.rebuild();
  process.exit(0);
} else {
  await context.watch();
}