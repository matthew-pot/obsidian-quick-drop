import { describe, expect, it } from "vitest";
import { en } from "../src/i18n/en";
import { ja } from "../src/i18n/ja";
import { zh } from "../src/i18n/zh";
import { zhTW } from "../src/i18n/zh-TW";
import { ko } from "../src/i18n/ko";
import { fr } from "../src/i18n/fr";
import { de } from "../src/i18n/de";
import { es } from "../src/i18n/es";
import { ptBR } from "../src/i18n/pt-BR";
import { it as itDict } from "../src/i18n/it";

const all = { ja, zh, "zh-TW": zhTW, ko, fr, de, es, "pt-BR": ptBR, it: itDict } as Record<string, Record<string, unknown>>;
const forms = (v: unknown): string[] => (typeof v === "string" ? [v] : Object.values(v as Record<string, string>));
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
// 訳しても英語と同じになってよい語（製品名、国際的に同じ綴りの語）
const SAME_OK = new Set(["view.title", "camera.experimental", "word.photo", "word.video", "tags.label"]);

describe("辞書の完全性", () => {
  for (const [code, dict] of Object.entries(all)) {
    it(`${code}：キーがすべてあり、余分なキーが無い`, () => {
      expect(Object.keys(dict).sort()).toEqual(Object.keys(en).sort());
    });
    it(`${code}：差し込み変数が英語と一致する`, () => {
      for (const [k, v] of Object.entries(en)) {
        const want = new Set(forms(v).map(vars));
        for (const f of forms(dict[k])) expect(want.has(vars(f)), `${k}: ${f}`).toBe(true);
      }
    });
    it(`${code}：英語のままの文言が無い`, () => {
      const same = Object.keys(en).filter((k) => !SAME_OK.has(k) && JSON.stringify(dict[k]) === JSON.stringify((en as Record<string, unknown>)[k]));
      expect(same).toEqual([]);
    });
  }
});
