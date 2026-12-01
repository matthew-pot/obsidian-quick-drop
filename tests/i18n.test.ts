import { describe, expect, it } from "vitest";
import { parseTags } from "../src/plan/tags";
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
import { id } from "../src/i18n/id";
import { tr } from "../src/i18n/tr";
import { uk } from "../src/i18n/uk";
import { vi } from "../src/i18n/vi";
import { ru } from "../src/i18n/ru";
import { Translator } from "../src/i18n";
import { SUPPORTED_LOCALES } from "../src/i18n/locale";

const all = { ja, zh, "zh-TW": zhTW, ko, fr, de, es, "pt-BR": ptBR, it: itDict, id, tr, uk, vi, ru } as Record<string, Record<string, unknown>>;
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

// タグ欄の入力例は、そのまま入力しても通り、時がたっても古くならないものにする。
// （0.1.1までは「#2026」で、数字だけのため無効なタグだった。年は翌年には古くなる）
describe("タグ欄の入力例", () => {
  const dicts = { en, ...all } as Record<string, Record<string, unknown>>;
  for (const [code, dict] of Object.entries(dicts)) {
    it(`${code}：すべて有効なタグで、年などの数字を含まない`, () => {
      const ph = dict["tags.placeholder"] as string;
      const r = parseTags(ph);
      expect(r.invalid, ph).toEqual([]);
      expect(r.tags.length, ph).toBeGreaterThanOrEqual(2);
      expect(ph, ph).not.toMatch(/\p{Nd}/u);
    });
  }
});

describe("対応言語の一覧", () => {
  it("SUPPORTED_LOCALES と辞書が一致する（15言語）", () => {
    expect([...SUPPORTED_LOCALES].sort()).toEqual(["en", ...Object.keys(all)].sort());
    expect(SUPPORTED_LOCALES.length).toBe(15);
  });
});

describe("件数の語形", () => {
  for (const [code, dict] of Object.entries(all)) {
    it(`${code}：件数の形は、その言語の複数形の分類に存在する名前だけを使う`, () => {
      const cats = new Set<string>(new Intl.PluralRules(code).resolvedOptions().pluralCategories);
      for (const [k, v] of Object.entries(dict)) {
        if (typeof v === "string") continue;
        const forms = Object.keys(v as object);
        expect(forms, k).toContain("other");
        for (const f of forms) expect(cats.has(f), `${k}: ${f}`).toBe(true);
      }
    });
  }

  for (const [code, dict] of Object.entries({ uk, ru })) {
    it(`${code}：件数の文言は one・few・many・other の4形を持つ`, () => {
      for (const [k, v] of Object.entries(dict)) {
        if (typeof v === "string") continue;
        expect(Object.keys(v).sort(), k).toEqual(["few", "many", "one", "other"]);
      }
    });
  }

  it.each([
    [1, "Створено 1 нотатку"],
    [3, "Створено 3 нотатки"],
    [5, "Створено 5 нотаток"],
    [11, "Створено 11 нотаток"],
    [21, "Створено 21 нотатку"],
    [22, "Створено 22 нотатки"],
    [25, "Створено 25 нотаток"],
  ])("uk：%i → %s", (count, expected) => {
    expect(new Translator("uk").t("notice.created", { count })).toBe(expected);
  });

  it.each([
    [1, "Создана 1 заметка"],
    [3, "Создано 3 заметки"],
    [5, "Создано 5 заметок"],
    [11, "Создано 11 заметок"],
    [21, "Создана 21 заметка"],
    [22, "Создано 22 заметки"],
    [25, "Создано 25 заметок"],
  ])("ru：%i → %s", (count, expected) => {
    expect(new Translator("ru").t("notice.created", { count })).toBe(expected);
  });

  it("2形の言語の選び方は変わらない（en・de）", () => {
    expect(new Translator("en").t("notice.created", { count: 1 })).toBe("Created 1 note");
    expect(new Translator("en").t("notice.created", { count: 2 })).toBe("Created 2 notes");
    expect(new Translator("de").t("notice.created", { count: 5 })).toBe("5 Notizen erstellt");
  });

  it("数で形を変えない言語は1形のまま（id・tr・vi）", () => {
    expect(new Translator("id").t("notice.created", { count: 3 })).toBe("3 catatan dibuat");
    expect(new Translator("tr").t("notice.created", { count: 3 })).toBe("3 not oluşturuldu");
    expect(new Translator("vi").t("notice.created", { count: 3 })).toBe("Đã tạo 3 ghi chú");
  });
});
