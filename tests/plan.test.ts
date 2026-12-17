import { describe, expect, it } from "vitest";
import { buildPlan, isTitleMasked, largeItems, type PlanItem } from "../src/plan/plan";

const AUTO = "2026-11-29 1430";
const item = (id: string, name: string, extra: Partial<PlanItem> = {}): PlanItem => ({
  id,
  name,
  mime: "",
  size: 10,
  ...extra,
});

describe("5.1 作られるノートの数とタイトル", () => {
  // 件数 × まとめる × タイトル入力の有無
  const table: [number, boolean, string, string[], boolean][] = [
    [1, false, "", ["photo0.md"], false],
    [1, true, "", ["photo0.md"], false],
    [1, false, "旅", ["旅.md"], false],
    [1, true, "旅", ["旅.md"], false],
    [3, true, "", [`${AUTO}.md`], false],
    [3, true, "旅", ["旅.md"], false],
    [3, false, "", ["photo0.md", "photo1.md", "photo2.md"], false],
    [3, false, "旅", ["photo0.md", "photo1.md", "photo2.md"], true],
  ];
  it.each(table)("%i件 まとめる=%s タイトル=%j", (n, merge, title, notes, ignored) => {
    const items = Array.from({ length: n }, (_, i) => item(String(i), `photo${i}.jpg`));
    const plan = buildPlan({ items, merge, title, autoTitle: AUTO, existingNames: [] });
    expect(plan.units.map((u) => u.noteFileName)).toEqual(notes);
    expect(plan.titleIgnored).toBe(ignored);
  });

  it("0件でタイトルもメモも無ければ何も作らない", () => {
    expect(buildPlan({ items: [], merge: false, title: " ", memo: "\n", autoTitle: AUTO, existingNames: [] }).units).toEqual([]);
  });

  it.each([
    ["買い物", "", "買い物.md"],
    ["買い物", "牛乳", "買い物 1.md"],
    ["", "\n牛乳を買う\n卵も", "牛乳を買う.md"],
    ["", "...", `${AUTO}.md`],
  ])("0件でも タイトル=%j メモ=%j なら添付のないノートを1つ作る", (title, memo, note) => {
    const existingNames = memo === "牛乳" ? ["買い物.md"] : [];
    const plan = buildPlan({ items: [], merge: false, title, memo, autoTitle: AUTO, existingNames });
    expect(plan).toEqual({ units: [{ itemIds: [], noteFileName: note, kind: "compose", attachments: [] }], titleIgnored: false });
  });

  it("まとめるときは受け取った順に埋め込む", () => {
    const items = [item("a", "b.png"), item("b", "a.mp3"), item("c", "c.zip")];
    const plan = buildPlan({ items, merge: true, title: "", autoTitle: AUTO, existingNames: [] });
    const u = plan.units[0]!;
    expect(u.attachments.map((a) => a.itemId)).toEqual(["a", "b", "c"]);
    expect(u.attachments.map((a) => a.embed)).toEqual([true, true, false]);
  });

  it("タイトルの前後の空白は入力なしとみなす", () => {
    const plan = buildPlan({ items: [item("a", "x.png")], merge: false, title: "  ", autoTitle: AUTO, existingNames: [] });
    expect(plan.units[0]!.noteFileName).toBe("x.md");
  });
});

describe("3.3 マスク", () => {
  it("まとめるオフで2件以上のときだけ", () => {
    expect(isTitleMasked(0, false)).toBe(false);
    expect(isTitleMasked(1, false)).toBe(false);
    expect(isTitleMasked(2, false)).toBe(true);
    expect(isTitleMasked(2, true)).toBe(false);
  });
});

describe("名前の衝突", () => {
  it("同じ回の中で photo.jpg と photo.png を分けて作る", () => {
    const items = [item("a", "photo.jpg"), item("b", "photo.png")];
    const plan = buildPlan({ items, merge: false, title: "", autoTitle: AUTO, existingNames: [] });
    expect(plan.units.map((u) => u.noteFileName)).toEqual(["photo.md", "photo 1.md"]);
    expect(plan.units.map((u) => u.attachments[0])).toMatchObject([{ fileName: "photo.jpg" }, { fileName: "photo.png" }]);
  });

  it("既存のノートと大文字小文字だけ違う重複", () => {
    const plan = buildPlan({
      items: [item("a", "photo.jpg")],
      merge: false,
      title: "",
      autoTitle: AUTO,
      existingNames: ["Photo.md", "photo 1.md"],
    });
    expect(plan.units[0]!.noteFileName).toBe("photo 2.md");
  });

  it("添付の拡張子が違えば、同じ名前のノートがあっても添付名は変えない（連番は保存時にObsidianが付ける）", () => {
    const plan = buildPlan({ items: [item("a", "photo.jpg")], merge: false, title: "", autoTitle: AUTO, existingNames: ["photo.jpg"] });
    expect(plan.units[0]!.attachments[0]).toMatchObject({ mode: "attachment", fileName: "photo.jpg" });
  });

  it("名前が空になるファイルは自動タイトルを使う", () => {
    const plan = buildPlan({ items: [item("a", "....png")], merge: false, title: "", autoTitle: AUTO, existingNames: [] });
    expect(plan.units[0]!.noteFileName).toBe(`${AUTO}.md`);
  });

  it("タイトルの禁止文字も整える", () => {
    const plan = buildPlan({ items: [item("a", "x.png")], merge: false, title: "a/b: c", autoTitle: AUTO, existingNames: [] });
    expect(plan.units[0]!.noteFileName).toBe("a-b- c.md");
  });
});

describe("5.4 Markdownの取り込み", () => {
  it("1件のときはノートとして取り込む", () => {
    const plan = buildPlan({ items: [item("a", "memo.md")], merge: false, title: "", autoTitle: AUTO, existingNames: [] });
    expect(plan.units[0]).toMatchObject({ kind: "import", noteFileName: "memo.md", importItemId: "a", attachments: [] });
  });

  it("分けて作るときもノートとして取り込む", () => {
    const plan = buildPlan({
      items: [item("a", "memo.md"), item("b", "p.png")],
      merge: false,
      title: "",
      autoTitle: AUTO,
      existingNames: ["memo.md"],
    });
    expect(plan.units.map((u) => [u.kind, u.noteFileName])).toEqual([
      ["import", "memo 1.md"],
      ["compose", "p.md"],
    ]);
  });

  it("まとめるときはノートのフォルダに複製して埋め込む。まとめたノートと名前が衝突しない", () => {
    const plan = buildPlan({
      items: [item("a", "旅.md"), item("b", "p.png")],
      merge: true,
      title: "旅",
      autoTitle: AUTO,
      existingNames: [],
    });
    const u = plan.units[0]!;
    expect(u.noteFileName).toBe("旅.md");
    expect(u.attachments[0]).toEqual({ itemId: "a", mode: "note-copy", fileName: "旅 1.md", embed: true });
  });
});

describe("撮影・録音（保存済み）", () => {
  it("保存済みのものは保存し直さず、そのパスを使う", () => {
    const saved = item("r", "録音 2026-11-29 143012.m4a", { savedPath: "att/録音 2026-11-29 143012.m4a", size: 999 });
    const plan = buildPlan({ items: [saved], merge: false, title: "", autoTitle: AUTO, existingNames: [] });
    expect(plan.units[0]).toMatchObject({
      noteFileName: "録音 2026-11-29 143012.md",
      attachments: [{ mode: "existing", path: "att/録音 2026-11-29 143012.m4a", embed: true }],
    });
    expect(largeItems([saved], 1)).toEqual([]);
  });
});

describe("7章 大きなファイル", () => {
  it("閾値を超えるものだけ", () => {
    const items = [item("a", "a.mp4", { size: 101 }), item("b", "b.mp4", { size: 100 })];
    expect(largeItems(items, 100).map((i) => i.id)).toEqual(["a"]);
  });
});
