// 10.3 の規約を機械的に確かめる。違反があれば終了コード1。
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

const rules = [
  [/\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML/, "innerHTML などを使わない"],
  [/\.style\.[a-zA-Z]+\s*=|\.style\.setProperty|setAttribute\(\s*["']style/, "el.style を直接書かない"],
  [/(?<![.\w])document\./, "document を直接使わない（要素の doc）"],
  [/\.adapter\b/, "adapter を直接使わない"],
  [/\bas any\b/, "any を使わない"],
];

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".ts")) files.push(p);
  }
})("src");

// グローバルの app：ファイル内で app を引数・分割代入・変数として宣言していないのに app. を使っていれば違反
const GLOBAL_APP = /(?<![.\w])app\.(vault|workspace|fileManager|metadataCache)/;
const DECLARES_APP = /\(\s*app\s*:|,\s*app\s*:|\{[^}]*\bapp\b[^}]*\}\s*=|\b(const|let)\s+app\b/;

let bad = 0;
for (const f of files) {
  const source = readFileSync(f, "utf8");
  if (GLOBAL_APP.test(source) && !DECLARES_APP.test(source)) {
    bad++;
    console.log(`${f}  グローバルの app を使わない（this.app）`);
  }
  source
    .split("\n")
    .forEach((text, i) => {
      if (text.trim().startsWith("//")) return;
      for (const [re, why] of rules) {
        // 理由をコードのコメントに書いた行だけ、その規則を外せる（例：// rules-allow: adapter）
        if (why.includes("adapter") && /\/\/ rules-allow: adapter\b/.test(text)) continue;
        if (re.test(text)) {
          bad++;
          console.log(`${f}:${i + 1}  ${why}\n    ${text.trim()}`);
        }
      }
    });
}
console.log(bad === 0 ? `OK（${files.length}ファイル）` : `${bad}件の違反`);
process.exit(bad === 0 ? 0 : 1);
