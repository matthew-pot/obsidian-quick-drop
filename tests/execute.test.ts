import { describe, expect, it } from "vitest";
import { buildPlan, type PlanItem } from "../src/plan/plan";
import { executePlan, joinPath, type CreationOrder, type FileRef, type VaultPort } from "../src/run/execute";

const AUTO = "2026-11-29 1430";

/** Vaultを模した偽物。操作の記録と、指定した操作での失敗を持つ。 */
class FakeVault implements VaultPort {
  files = new Map<string, string | ArrayBuffer>();
  trashed: string[] = [];
  log: string[] = [];
  failOn: (op: string, arg: string) => boolean = () => false;
  sources = new Map<string, string>();
  attachmentFolder = "att";

  private check(op: string, arg: string) {
    this.log.push(`${op} ${arg}`);
    if (this.failOn(op, arg)) throw new Error(`fail ${op} ${arg}`);
  }
  async readBinary(id: string) {
    this.check("read", id);
    if (!this.sources.has(id)) throw new Error("gone");
    return new TextEncoder().encode(this.sources.get(id)).buffer as ArrayBuffer;
  }
  async readText(id: string) {
    this.check("read", id);
    if (!this.sources.has(id)) throw new Error("gone");
    return this.sources.get(id)!;
  }
  async resolveAttachmentPath(fileName: string, _notePath: string) {
    this.check("resolve", fileName);
    const dot = fileName.lastIndexOf(".");
    const [b, e] = dot > 0 ? [fileName.slice(0, dot), fileName.slice(dot)] : [fileName, ""];
    let p = `${this.attachmentFolder}/${fileName}`;
    for (let n = 1; this.files.has(p); n++) p = `${this.attachmentFolder}/${b} ${n}${e}`;
    return p;
  }
  async createBinary(path: string, data: ArrayBuffer) {
    this.check("createBinary", path);
    if (this.files.has(path)) throw new Error("exists");
    this.files.set(path, data);
    return { path };
  }
  async createText(path: string, text: string) {
    this.check("createText", path);
    if (this.files.has(path)) throw new Error("exists");
    this.files.set(path, text);
    return { path };
  }
  async writeText(f: FileRef, text: string) {
    this.check("writeText", f.path);
    this.files.set(f.path, text);
  }
  getFile(path: string) {
    return this.files.has(path) ? { path } : null;
  }
  link(f: FileRef, _n: string, embed: boolean) {
    return `${embed ? "!" : ""}[[${f.path.split("/").pop()}]]`;
  }
  async processFrontMatter(f: FileRef, fn: (fm: Record<string, unknown>) => void) {
    this.check("frontmatter", f.path);
    const fm: Record<string, unknown> = {};
    fn(fm);
    const text = this.files.get(f.path) as string;
    this.files.set(f.path, `---\n${JSON.stringify(fm)}\n---\n${text}`);
  }
  async trash(f: FileRef) {
    this.check("trash", f.path);
    this.files.delete(f.path);
    this.trashed.push(f.path);
  }
}

const it_ = (id: string, name: string, extra: Partial<PlanItem> = {}): PlanItem => ({ id, name, mime: "", size: 1, ...extra });

function setup(items: PlanItem[], merge: boolean, v = new FakeVault()) {
  for (const i of items) if (!i.savedPath) v.sources.set(i.id, `data-${i.id}`);
  const plan = buildPlan({ items, merge, title: "", autoTitle: AUTO, existingNames: [] });
  return { v, plan };
}

const opts = (order: CreationOrder = "attachments-first") => ({
  noteFolder: "notes",
  tags: ["旅行"],
  created: "2026-11-29T14:30",
  order,
});

describe("5.6 作成の手順", () => {
  it("添付を1件ずつ（読み込み→保存先→保存）、その後ノート、最後にフロントマター", async () => {
    const { v, plan } = setup([it_("a", "p.png"), it_("b", "r.mp3")], true);
    const r = await executePlan(v, plan, opts());
    expect(r.map((x) => x.ok)).toEqual([true]);
    expect(v.log).toEqual([
      "read a",
      "resolve p.png",
      "createBinary att/p.png",
      "read b",
      "resolve r.mp3",
      "createBinary att/r.mp3",
      `createText notes/${AUTO}.md`,
      `frontmatter notes/${AUTO}.md`,
    ]);
    expect(v.files.get(`notes/${AUTO}.md`)).toBe(
      `---\n{"tags":["旅行"],"created":"2026-11-29T14:30"}\n---\n![[p.png]]\n\n![[r.mp3]]\n`,
    );
  });

  it("同名の添付2件は順に保存先を決めるので衝突しない", async () => {
    const { v, plan } = setup([it_("a", "p.png"), it_("b", "p.png")], true);
    const r = await executePlan(v, plan, opts());
    expect(r[0]!.ok).toBe(true);
    expect([...v.files.keys()].filter((k) => k.startsWith("att/"))).toEqual(["att/p.png", "att/p 1.png"]);
  });

  it("note-first の順では空のノートを先に作り、本文を後から書く", async () => {
    const { v, plan } = setup([it_("a", "p.png")], false);
    await executePlan(v, plan, opts("note-first"));
    expect(v.log).toEqual(["createText notes/p.md", "read a", "resolve p.png", "createBinary att/p.png", "writeText notes/p.md", "frontmatter notes/p.md"]);
  });

  it("リンクにする種類は「!」を付けない", async () => {
    const { v, plan } = setup([it_("a", "x.zip")], false);
    await executePlan(v, plan, { ...opts(), tags: [], created: null });
    expect(v.files.get("notes/x.md")).toBe("---\n{}\n---\n[[x.zip]]\n");
  });

  it("Markdownはノートとして取り込み、フロントマターを足す", async () => {
    const { v, plan } = setup([it_("m", "memo.md")], false);
    await executePlan(v, plan, opts());
    expect(v.log).toEqual(["read m", "createText notes/memo.md", "frontmatter notes/memo.md"]);
    expect(v.files.get("notes/memo.md")).toContain("data-m");
  });

  it("まとめるときのMarkdownはノートのフォルダに複製して埋め込む", async () => {
    const { v, plan } = setup([it_("m", "memo.md"), it_("a", "p.png")], true);
    await executePlan(v, plan, opts());
    expect(v.files.get("notes/memo.md")).toBe("data-m");
    expect(v.files.get(`notes/${AUTO}.md`)).toContain("![[memo.md]]\n\n![[p.png]]");
  });

  it("保存済みの録音は保存し直さずに埋め込む", async () => {
    const v = new FakeVault();
    v.files.set("att/録音.m4a", "rec");
    const { plan } = setup([it_("r", "録音.m4a", { savedPath: "att/録音.m4a" })], false, v);
    await executePlan(v, plan, opts());
    expect(v.log).not.toContain("resolve 録音.m4a");
    expect(v.files.get("notes/録音.md")).toContain("![[録音.m4a]]");
  });

  it("進み具合を単位ごとに知らせる", async () => {
    const { v, plan } = setup([it_("a", "a.png"), it_("b", "b.png")], false);
    const seen: string[] = [];
    await executePlan(v, plan, { ...opts(), onProgress: (d, t) => seen.push(`${d}/${t}`) });
    expect(seen).toEqual(["0/2", "1/2", "2/2"]);
  });
});

describe("5.6 取り消し", () => {
  const steps: [string, (op: string, arg: string) => boolean, string[]][] = [
    ["2件目の読み込み", (op, a) => op === "read" && a === "b", []],
    ["2件目の保存先の決定", (op, a) => op === "resolve" && a === "r.mp3", []],
    ["2件目の保存", (op, a) => op === "createBinary" && a === "att/r.mp3", []],
    ["ノートの作成", (op) => op === "createText", []],
    ["フロントマター", (op) => op === "frontmatter", []],
  ];
  it.each(steps)("%sで失敗すると、その単位が作ったファイルだけが消え、既存と保存済みの録音は残る", async (_n, fail, _x) => {
    const v = new FakeVault();
    v.files.set("att/old.png", "old"); // 既存のファイル
    v.files.set("att/rec.m4a", "rec"); // 保存済みの録音
    const items = [it_("a", "p.png"), it_("b", "r.mp3"), it_("c", "rec.m4a", { savedPath: "att/rec.m4a" })];
    const { plan } = setup(items, true, v);
    v.failOn = fail;
    const r = await executePlan(v, plan, opts());
    expect(r[0]!.ok).toBe(false);
    expect(r[0]!.error).toBeTruthy();
    expect([...v.files.keys()].sort()).toEqual(["att/old.png", "att/rec.m4a"]);
    expect(v.trashed).not.toContain("att/rec.m4a");
    expect(v.trashed).not.toContain("att/old.png");
  });

  it("取り消しは作った順の逆に行う", async () => {
    const { v, plan } = setup([it_("a", "p.png"), it_("b", "r.mp3")], true);
    v.failOn = (op) => op === "frontmatter";
    await executePlan(v, plan, opts());
    expect(v.trashed).toEqual([`notes/${AUTO}.md`, "att/r.mp3", "att/p.png"]);
  });

  it("note-first で失敗しても、空のノートを残さない", async () => {
    const { v, plan } = setup([it_("a", "p.png")], false);
    v.failOn = (op) => op === "createBinary";
    const r = await executePlan(v, plan, opts("note-first"));
    expect(r[0]!.ok).toBe(false);
    expect(v.files.size).toBe(0);
  });

  it("取り消しにも失敗したら、残ったパスを返す", async () => {
    const { v, plan } = setup([it_("a", "p.png")], false);
    v.failOn = (op, a) => op === "frontmatter" || (op === "trash" && a === "att/p.png");
    const r = await executePlan(v, plan, opts());
    expect(r[0]!.leftovers).toEqual(["att/p.png"]);
  });

  it("5件中3件目が失敗しても、4・5件目は作られる", async () => {
    const items = ["a", "b", "c", "d", "e"].map((x) => it_(x, `${x}.png`));
    const { v, plan } = setup(items, false);
    v.sources.delete("c"); // ドロップ後に元のファイルが消えた
    const r = await executePlan(v, plan, opts());
    expect(r.map((x) => x.ok)).toEqual([true, true, false, true, true]);
    expect(r[2]!.error).toBe("gone");
    expect(v.files.has("notes/d.md")).toBe(true);
    expect(v.files.has("notes/e.md")).toBe(true);
    expect(v.files.has("notes/c.md")).toBe(false);
  });

  it("作る直前に同名のノートができていたら、その単位だけ失敗して添付を取り消す", async () => {
    const { v, plan } = setup([it_("a", "p.png")], false);
    v.files.set("notes/p.md", "someone else");
    const r = await executePlan(v, plan, opts());
    expect(r[0]!.ok).toBe(false);
    expect(v.files.get("notes/p.md")).toBe("someone else");
    expect(v.files.has("att/p.png")).toBe(false);
  });
});

describe("joinPath", () => {
  it("ルートと入れ子", () => {
    expect(joinPath("", "a.md")).toBe("a.md");
    expect(joinPath("/", "a.md")).toBe("a.md");
    expect(joinPath("x/y/", "a.md")).toBe("x/y/a.md");
  });
});
