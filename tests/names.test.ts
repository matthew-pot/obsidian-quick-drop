import { describe, expect, it } from "vitest";
import { claimUnique, fitBytes, makeName, nameKey, sanitizeBase, utf8Bytes } from "../src/plan/names";

const AUTO = "2026-11-29 1430";

describe("5.2 名前の決め方", () => {
  it("1. NFDの濁点をNFCにそろえる", () => {
    const nfd = "がき".normalize("NFD"); // が + き
    expect(nfd).not.toBe("がき");
    expect(sanitizeBase(nfd, AUTO)).toBe("がき");
  });

  it("2. 禁止文字・リンクを壊す文字・制御文字を「-」にする", () => {
    expect(sanitizeBase('a\\b/c:d*e?f"g<h>i|j', AUTO)).toBe("a-b-c-d-e-f-g-h-i-j");
    expect(sanitizeBase("x#y^z[w]", AUTO)).toBe("x-y-z-w-");
    expect(sanitizeBase("tab\there\u0007", AUTO)).toBe("tab-here-");
  });

  it("3. 前後の空白、先頭の「.」、末尾の「.」と空白を取り除く", () => {
    expect(sanitizeBase("  .hidden  ", AUTO)).toBe("hidden");
    expect(sanitizeBase("..dots...", AUTO)).toBe("dots");
    expect(sanitizeBase("　全角空白　", AUTO)).toBe("全角空白");
    expect(sanitizeBase("end. . .", AUTO)).toBe("end");
  });

  it("4. 空になったら自動タイトルを使う", () => {
    expect(sanitizeBase("", AUTO)).toBe(AUTO);
    expect(sanitizeBase(" ... ", AUTO)).toBe(AUTO);
    // 自動タイトルの書式に禁止文字があっても整える
    expect(sanitizeBase("", "2026-11-29 14:30")).toBe("2026-11-29 14-30");
    expect(sanitizeBase("", "")).toBe("Untitled");
  });

  it("5. Windowsの予約名には「-」を足す（大文字小文字を問わない）", () => {
    for (const r of ["CON", "prn", "Aux", "NUL", "COM1", "com9", "LPT1", "lpt9"]) {
      expect(sanitizeBase(r, AUTO)).toBe(r + "-");
    }
    expect(sanitizeBase("CONSOLE", AUTO)).toBe("CONSOLE");
    expect(sanitizeBase("COM10", AUTO)).toBe("COM10");
    expect(makeName("con", "txt", AUTO)).toEqual({ base: "con-", ext: "txt" });
  });

  it("6. 拡張子を含めて200バイトに収め、文字の途中で切らない", () => {
    const long = "あ".repeat(100); // 300バイト
    const { base, ext } = makeName(long, "md", AUTO);
    expect(utf8Bytes(`${base}.${ext}`)).toBeLessThanOrEqual(200);
    expect(base).toBe("あ".repeat(65)); // 195 + ".md"3 = 198
  });

  it("6. 絵文字（書記素）の途中で切らない", () => {
    const family = "👨‍👩‍👧"; // 18バイト、1書記素
    const s = "a".repeat(190) + family;
    const cut = fitBytes(s, "md");
    expect(cut).toBe("a".repeat(190));
    expect(fitBytes("a".repeat(170) + family, "md")).toBe("a".repeat(170) + family);
  });

  it("6. 削った末尾の空白と点も取り除く", () => {
    const s = "a".repeat(195) + " .bbbbbb";
    expect(fitBytes(s, "md")).toBe("a".repeat(195));
  });

  it("拡張子の大文字小文字は保つ", () => {
    expect(makeName("IMG_0001", "JPG", AUTO)).toEqual({ base: "IMG_0001", ext: "JPG" });
  });
});

describe("5.2 手順7 連番", () => {
  it("既存と重複すると「 1」を付ける", () => {
    const taken = new Set([nameKey("photo.md")]);
    expect(claimUnique("photo", "md", taken)).toBe("photo 1");
  });

  it("大文字小文字だけ違う重複も重複とみなす", () => {
    const taken = new Set([nameKey("Photo.MD")]);
    expect(claimUnique("photo", "md", taken)).toBe("photo 1");
  });

  it("「 1」が既にあれば空いている最小の番号を使う", () => {
    const taken = new Set(["photo.md", "photo 1.md", "photo 3.md"].map(nameKey));
    expect(claimUnique("photo", "md", taken)).toBe("photo 2");
  });

  it("同じ回にこれから作る名前も使用済みとして数える", () => {
    const taken = new Set<string>();
    expect(claimUnique("photo", "md", taken)).toBe("photo");
    expect(claimUnique("photo", "md", taken)).toBe("photo 1");
    expect(claimUnique("photo", "md", taken)).toBe("photo 2");
  });

  it("NFDの既存名とNFCの新名を同じとみなす", () => {
    const taken = new Set([nameKey("が.md".normalize("NFD"))]);
    expect(claimUnique("が", "md", taken)).toBe("が 1");
  });
});

describe("追加の境界（修正の回帰試験）", () => {
  it("削った結果が予約名になったら「-」を足す", () => {
    expect(fitBytes("con" + " ".repeat(10) + "x".repeat(300), "md", 12)).toBe("con-");
  });
  it("長すぎる拡張子は32バイトに切る", () => {
    const { ext } = makeName("a", "x".repeat(100), AUTO);
    expect(ext).toBe("x".repeat(32));
  });
});
