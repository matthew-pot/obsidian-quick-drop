import { describe, expect, it } from "vitest";
import { parseTags, isValidTag } from "../src/plan/tags";
import { classify, isEmbeddable, splitExtension } from "../src/plan/kinds";
import { mergeFrontmatter } from "../src/plan/frontmatter";
import { resolveLocale } from "../src/i18n/locale";

describe("5.3 タグ", () => {
  it("半角・全角の空白と3種のカンマで区切る", () => {
    expect(parseTags("#旅行 #2026年　a,b、c，d").tags).toEqual(["旅行", "2026年", "a", "b", "c", "d"]);
  });

  it("先頭の # と ＃ はあってもなくてもよい", () => {
    expect(parseTags("#a ＃b c").tags).toEqual(["a", "b", "c"]);
  });

  it("階層タグ", () => {
    expect(parseTags("#project/sub").tags).toEqual(["project/sub"]);
  });

  it("数字だけ、空の階層、使えない記号は無効", () => {
    const r = parseTags("#1984 #a//b #a/ #/a #a.b #y1984 #a-b_c");
    expect(r.tags).toEqual(["y1984", "a-b_c"]);
    expect(r.invalid).toEqual(["#1984", "#a//b", "#a/", "#/a", "#a.b"]);
  });

  it("大文字小文字だけの重複は先のものを残す", () => {
    expect(parseTags("Travel travel TRAVEL").tags).toEqual(["Travel"]);
  });

  it("空の入力と「#」だけは何も返さない", () => {
    expect(parseTags("")).toEqual({ tags: [], invalid: [] });
    expect(parseTags(" # ＃ ")).toEqual({ tags: [], invalid: [] });
  });

  it("「##a」は無効（# は1つだけ外す）", () => {
    expect(isValidTag("#a")).toBe(false);
    expect(parseTags("##a").invalid).toEqual(["##a"]);
  });

  it("各言語の文字を受け付ける", () => {
    expect(parseTags("日本語 한국어 Ελληνικά café").tags).toHaveLength(4);
  });
});

describe("4.2 種類の判定", () => {
  const cases: [string, string][] = [
    ...["avif", "bmp", "gif", "jpeg", "jpg", "png", "svg", "webp"].map((e) => [`x.${e}`, "image"] as [string, string]),
    ...["flac", "m4a", "mp3", "ogg", "wav", "3gp"].map((e) => [`x.${e}`, "audio"] as [string, string]),
    ...["mkv", "mov", "mp4", "ogv"].map((e) => [`x.${e}`, "video"] as [string, string]),
    ["x.pdf", "pdf"],
    ["x.md", "markdown"],
    ["x.heic", "other"],
    ["x.heif", "other"],
    ["x.aac", "other"],
    ["x.opus", "other"],
    ["x.m4v", "other"],
    ["x.zip", "other"],
    ["x.docx", "other"],
    ["x.txt", "other"],
  ];
  it.each(cases)("%s → %s", (name, kind) => {
    expect(classify(name)).toBe(kind);
  });

  it("大文字の拡張子", () => {
    expect(classify("IMG.JPG")).toBe("image");
    expect(classify("A.PDF")).toBe("pdf");
  });

  it("拡張子なし、先頭の点だけ", () => {
    expect(classify("README")).toBe("other");
    expect(classify(".env")).toBe("other");
    expect(splitExtension(".env")).toEqual({ base: ".env", ext: "" });
    expect(splitExtension("a.")).toEqual({ base: "a.", ext: "" });
  });

  it("webm は MIME で音声と動画を見分け、不明なら動画", () => {
    expect(classify("r.webm", "audio/webm")).toBe("audio");
    expect(classify("r.webm", "video/webm")).toBe("video");
    expect(classify("r.webm", "")).toBe("video");
  });

  it("埋め込みは画像・音声・動画・PDFだけ", () => {
    expect(isEmbeddable("image")).toBe(true);
    expect(isEmbeddable("pdf")).toBe(true);
    expect(isEmbeddable("other")).toBe(false);
    expect(isEmbeddable("markdown")).toBe(false);
  });
});

describe("5.4 フロントマターの合流", () => {
  it("フロントマターなし", () => {
    const fm: Record<string, unknown> = {};
    mergeFrontmatter(fm, ["旅行", "2026年"], "2026-11-29T14:30");
    expect(fm).toEqual({ tags: ["旅行", "2026年"], created: "2026-11-29T14:30" });
  });

  it("既存の値を消さず、tags を合流し、created は上書きしない", () => {
    const fm: Record<string, unknown> = { title: "x", tags: ["A", "b"], created: "2020-01-01" };
    mergeFrontmatter(fm, ["a", "c"], "2026-11-29T14:30");
    expect(fm).toEqual({ title: "x", tags: ["A", "b", "c"], created: "2020-01-01" });
  });

  it("文字列の tags も合流する", () => {
    const fm: Record<string, unknown> = { tags: "#x, y" };
    mergeFrontmatter(fm, ["Y", "z"], null);
    expect(fm).toEqual({ tags: ["x", "y", "z"] });
  });

  it("既存の tags の「#」と空の項目を整え、全角の区切りも分ける", () => {
    const fm: Record<string, unknown> = { tags: ["#a", null, " ＃b ", 3] };
    mergeFrontmatter(fm, ["A", "c"], null);
    expect(fm).toEqual({ tags: ["a", "b", 3, "c"] });
    const fm2: Record<string, unknown> = { tags: "x、y\u3000z" };
    mergeFrontmatter(fm2, ["w"], null);
    expect(fm2).toEqual({ tags: ["x", "y", "z", "w"] });
  });

  it("created が null や空文字なら書く", () => {
    for (const v of [null, ""]) {
      const fm: Record<string, unknown> = { created: v };
      mergeFrontmatter(fm, [], "2026-11-29T14:30");
      expect(fm.created).toBe("2026-11-29T14:30");
    }
  });

  it("足すタグがなければ tags を作らない。created を書かない設定", () => {
    const fm: Record<string, unknown> = {};
    mergeFrontmatter(fm, [], null);
    expect(fm).toEqual({});
  });
});

describe("8章 言語の解決", () => {
  it.each([
    ["en", "en"],
    ["ja", "ja"],
    ["zh", "zh"],
    ["zh-TW", "zh-TW"],
    ["zh-tw", "zh-TW"],
    ["ko", "ko"],
    ["pt-BR", "pt-BR"],
    ["id", "id"],
    ["tr", "tr"],
    ["uk", "uk"],
    ["vi", "vi"],
    ["ru", "ru"],
    ["RU", "ru"],
    ["pt", "en"],
    ["pl", "en"],
    ["", "en"],
  ])("%s → %s", (code, expected) => {
    expect(resolveLocale(code)).toBe(expected);
  });
});
