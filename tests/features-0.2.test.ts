// @vitest-environment jsdom
// 0.2.0 で足した機能の試験：文字・URL、メモ、テンプレート、元の日時、Markdown の添付、
// タグの補完、保留リストの保持、貼り付け、フォルダ、Vault 内の重複。

import { beforeEach, describe, expect, it } from "vitest";
import { File as NodeFile } from "node:buffer";
import { Component, FakeApp, modals, notices } from "./obsidian-mock";
import { Translator } from "../src/i18n";
import { exifDateFromJpeg, parseExifDate } from "../src/plan/exif";
import { findLocalRefs, replaceRefs } from "../src/plan/mdlinks";
import { buildPlan, type PlanItem } from "../src/plan/plan";
import { currentTagToken, pushRecentTags, replaceTagToken } from "../src/plan/tags";
import { composeBody, insertAfterFrontmatter, renderTemplate } from "../src/plan/template";
import { textsFromTransfer, titleForText } from "../src/plan/text";
import { executePlan, type FileRef, type VaultPort } from "../src/run/execute";
import { resolveNoteFolder } from "../src/run/obsidianPort";
import { DEFAULT_SETTINGS, sanitizeSettings, type QuickDropSettings } from "../src/settings";
import { DropPanel } from "../src/ui/panel";
import { PendingStore, sanitizeStoredCaptures } from "../src/ui/pending";

// ---- 純粋関数 ----

describe("文字・URL", () => {
  it("uri-list のURLを1件ずつ、注釈と重複を除いて取り出す", () => {
    expect(textsFromTransfer("# comment\nhttps://a.example/x\nhttps://a.example/x\nhttps://b.example", "ignored")).toEqual([
      "https://a.example/x",
      "https://b.example",
    ]);
  });
  it("URLが無ければ text/plain を1件にし、空なら何も返さない", () => {
    expect(textsFromTransfer("", "  一行目\n二行目 ")).toEqual(["一行目\n二行目"]);
    expect(textsFromTransfer("", "  ")).toEqual([]);
  });
  it("タイトルはURLならホスト名とパスの最後、文なら最初の行", () => {
    expect(titleForText("https://www.example.com/docs/%E8%AA%AC%E6%98%8E")).toBe("example.com 説明");
    expect(titleForText("買い物\n牛乳")).toBe("買い物");
  });
  it("計画：文字は本文に入り、1件ならその文からタイトルを付ける", () => {
    const items: PlanItem[] = [{ id: "1", name: "x", mime: "text/plain", size: 3, text: "会議のメモ\n詳細" }];
    const plan = buildPlan({ items, merge: false, title: "", autoTitle: "auto", existingNames: [] });
    expect(plan.units[0]!.noteFileName).toBe("会議のメモ.md");
    expect(plan.units[0]!.attachments).toEqual([{ itemId: "1", mode: "text", text: "会議のメモ\n詳細", embed: false }]);
  });
});

describe("テンプレートとメモ", () => {
  const vars = {
    title: "旅行",
    content: "![[a.png]]",
    memo: "楽しかった",
    tags: ["旅行", "家族"],
    sources: ["a.png"],
    formatDate: (f: string) => `<${f}>`,
  };
  it("差し込みを置き換え、知らない記法は残す", () => {
    expect(renderTemplate("# {{title}}\n{{date}} {{time}} {{date:YYYY}}\n{{tags}}\n{{memo}}\n{{content}}\n{{source}} <% tp.x %> {{other}}", vars)).toBe(
      "# 旅行\n<YYYY-MM-DD> <HH:mm> <YYYY>\n#旅行 #家族\n楽しかった\n![[a.png]]\na.png <% tp.x %> {{other}}\n",
    );
  });
  it("{{content}} が無ければ最後に足す", () => {
    expect(renderTemplate("---\ntype: drop\n---\n# {{title}}\n", vars)).toBe("---\ntype: drop\n---\n# 旅行\n\n![[a.png]]\n");
  });
  it("テンプレートなしではメモ、空行、中身の順", () => {
    expect(composeBody(" メモ ", "![[a.png]]")).toBe("メモ\n\n![[a.png]]\n");
    expect(composeBody("", "![[a.png]]")).toBe("![[a.png]]\n");
    expect(composeBody("", "")).toBe("");
  });
  it("取り込む Markdown にはフロントマターの後にメモを入れる", () => {
    expect(insertAfterFrontmatter("---\na: 1\n---\n本文", "メモ")).toBe("---\na: 1\n---\nメモ\n\n本文");
    expect(insertAfterFrontmatter("本文", "メモ")).toBe("メモ\n\n本文");
    expect(insertAfterFrontmatter("本文", "")).toBe("本文");
  });
});

/** EXIF（IFD0 → Exif IFD → DateTimeOriginal）だけを持つ最小の JPEG。 */
function jpegWithExif(date: string, little = true): ArrayBuffer {
  const bytes: number[] = [];
  const u16 = (n: number, le = little) => (le ? [n & 0xff, n >> 8] : [n >> 8, n & 0xff]);
  const u32 = (n: number) => (little ? [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24] : [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
  const ascii = [...date].map((c) => c.charCodeAt(0)).concat([0]);
  // TIFF：ヘッダー(8) + IFD0(2+12+4=18) + ExifIFD(18) + 文字列
  const tiff = [
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...u16(42),
    ...u32(8),
    ...u16(1),
    ...u16(0x8769),
    ...u16(4),
    ...u32(1),
    ...u32(26),
    ...u32(0),
    ...u16(1),
    ...u16(0x9003),
    ...u16(2),
    ...u32(ascii.length),
    ...u32(44),
    ...u32(0),
    ...ascii,
  ];
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  bytes.push(0xff, 0xd8, 0xff, 0xe1, ...u16(app1.length + 2, false), ...app1, 0xff, 0xd9);
  return new Uint8Array(bytes).buffer;
}

describe("EXIF の撮影日時", () => {
  it("リトルエンディアンとビッグエンディアンの両方で読む", () => {
    for (const little of [true, false]) {
      const d = exifDateFromJpeg(jpegWithExif("2024:05:06 07:08:09", little))!;
      expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()]).toEqual([2024, 4, 6, 7, 8, 9]);
    }
  });
  it("JPEG でない・EXIF が無い・壊れた日付なら null", () => {
    expect(exifDateFromJpeg(new Uint8Array([1, 2, 3, 4]).buffer)).toBeNull();
    expect(exifDateFromJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]).buffer)).toBeNull();
    expect(parseExifDate("0000:00:00 00:00:00")).toBeNull();
  });
});

describe("Markdown の相対パスの参照", () => {
  const md = [
    "![写真](img/a%20b.png) [資料](<docs/x.pdf>) [他のノート](other.md) ![](https://e.com/x.png)",
    "![[assets/c.jpg|幅]] [[ノート]] ![[#見出し]]",
    "`![](code.png)`",
    "```",
    "![](fenced.png)",
    "```",
  ].join("\n");
  it("画像などの相対パスだけを拾い、URL・ノート・コードの中は除く", () => {
    expect(findLocalRefs(md).map((r) => [r.target, r.embed, r.alias])).toEqual([
      ["img/a b.png", true, "写真"],
      ["docs/x.pdf", false, "資料"],
      ["assets/c.jpg", true, "幅"],
    ]);
  });
  it("置き換えは null の参照を残す", () => {
    const refs = findLocalRefs("a ![](x.png) b ![](y.png)");
    expect(replaceRefs("a ![](x.png) b ![](y.png)", refs, (r) => (r.target === "x.png" ? "![[X]]" : null))).toBe("a ![[X]] b ![](y.png)");
  });
});

describe("タグ欄の補完", () => {
  it("カーソルの直前のタグを置き換え、空白を1つ置く", () => {
    expect(currentTagToken("#旅行 #仕", 6)).toEqual({ token: "仕", start: 4 });
    expect(replaceTagToken("#旅行 #仕", 6, "仕事/会議")).toEqual({ value: "#旅行 #仕事/会議 ", caret: 11 });
    expect(replaceTagToken("#a #b", 2, "abc")).toEqual({ value: "#abc #b", caret: 5 });
  });
  it("最近のタグは新しい順、大文字小文字の重複は1つ", () => {
    expect(pushRecentTags(["Work", "travel"], ["work", "家族"], 3)).toEqual(["work", "家族", "travel"]);
  });
  it("設定の recentTags は文字列だけを残す", () => {
    expect(sanitizeSettings({ recentTags: ["a", 1, "", "b"] }).recentTags).toEqual(["a", "b"]);
    expect(sanitizeSettings({}).createdSource).toBe("now");
  });
});

describe("保留リストの保持（PendingStore）", () => {
  it("撮影・録音の項目だけを保存し、起動時に Vault にあるものだけ戻す", () => {
    const saved: unknown[] = [];
    const s = new PendingStore(false, (c) => saved.push(c));
    s.setEntries([
      { id: "1", name: "a.m4a", size: 1, mime: "audio/mp4", lastModified: 1, savedPath: "att/a.m4a" },
      { id: "2", name: "b.png", size: 1, mime: "", lastModified: 1 },
    ]);
    expect(saved.at(-1)).toEqual([{ name: "a.m4a", size: 1, mime: "audio/mp4", lastModified: 1, savedPath: "att/a.m4a" }]);
    // 外部ファイルだけの変化では書かない
    s.setEntries([...s.entries, { id: "3", name: "c.png", size: 1, mime: "", lastModified: 1 }]);
    expect(saved).toHaveLength(1);

    const s2 = new PendingStore(false, (c) => saved.push(c));
    s2.restore(sanitizeStoredCaptures([...(saved[0] as object[]), { savedPath: "gone.m4a", name: "gone.m4a" }, 5]), (p) => p === "att/a.m4a");
    expect(s2.entries.map((e) => e.savedPath)).toEqual(["att/a.m4a"]);
  });
  it("Vault での名前の変更・削除に合わせる（作成中の削除は作成側に任せる）", () => {
    const s = new PendingStore(false);
    s.setEntries([{ id: "1", name: "a.m4a", size: 1, mime: "", lastModified: 1, savedPath: "att/a.m4a" }]);
    s.onVaultRename("att/a.m4a", "rec/b.m4a", "b.m4a");
    expect(s.entries[0]).toMatchObject({ savedPath: "rec/b.m4a", name: "b.m4a" });
    s.creating = true;
    s.onVaultDelete("rec/b.m4a");
    expect(s.entries).toHaveLength(1);
    s.creating = false;
    s.onVaultDelete("rec/b.m4a");
    expect(s.entries).toHaveLength(0);
  });
});

// ---- 実行 ----

class MiniVault implements VaultPort {
  files = new Map<string, string | ArrayBuffer>();
  sources = new Map<string, string>();
  relative = new Map<string, string>();
  copied: string[] = [];
  copyMode = false;
  async readBinary(id: string) {
    return new TextEncoder().encode(this.sources.get(id)).buffer;
  }
  async readText(id: string) {
    return this.sources.get(id)!;
  }
  async resolveAttachmentPath(fileName: string) {
    let p = `att/${fileName}`;
    for (let n = 1; this.files.has(p); n++) p = `att/${n}-${fileName}`;
    return p;
  }
  async createBinary(path: string, data: ArrayBuffer) {
    if (this.files.has(path)) throw new Error("exists");
    this.files.set(path, data);
    return { path };
  }
  async createText(path: string, text: string) {
    if (this.files.has(path)) throw new Error("exists");
    this.files.set(path, text);
    return { path };
  }
  async writeText(f: FileRef, text: string) {
    this.files.set(f.path, text);
  }
  getFile(path: string) {
    return this.files.has(path) ? { path } : null;
  }
  link(f: FileRef, _n: string, embed: boolean, alias?: string) {
    return `${embed ? "!" : ""}[[${f.path}${alias ? "|" + alias : ""}]]`;
  }
  async processFrontMatter(f: FileRef, fn: (fm: Record<string, unknown>) => void) {
    const fm: Record<string, unknown> = {};
    fn(fm);
    this.files.set(f.path, `---\n${JSON.stringify(fm)}\n---\n${this.files.get(f.path) as string}`);
  }
  async trash(f: FileRef) {
    this.files.delete(f.path);
  }
  async readRelative(_id: string, rel: string) {
    const v = this.relative.get(rel);
    return v === undefined ? null : new TextEncoder().encode(v).buffer;
  }
  async copyExternal(id: string, path: string) {
    if (!this.copyMode) return null;
    this.copied.push(id);
    this.files.set(path, "copied");
    return { path };
  }
}

const text = (v: MiniVault, p: string) => v.files.get(p) as string;

describe("実行：メモ・テンプレート・元の日時", () => {
  it("メモを先頭に、文字やURLを本文に入れる", async () => {
    const v = new MiniVault();
    v.sources.set("a", "img");
    const items: PlanItem[] = [
      { id: "a", name: "p.png", mime: "", size: 3 },
      { id: "t", name: "x", mime: "text/uri-list", size: 9, text: "https://e.com" },
    ];
    const plan = buildPlan({ items, merge: true, title: "旅", autoTitle: "auto", existingNames: [] });
    await executePlan(v, plan, { noteFolder: "", tags: [], created: null, order: "note-first", memo: "楽しかった" });
    expect(text(v, "旅.md")).toBe("---\n{}\n---\n楽しかった\n\n![[att/p.png]]\n\nhttps://e.com\n");
  });

  it.each([
    ["# {{title}}\n{{memo}}\n{{content}}", "# 題\nひとこと\n"],
    ["# {{title}}\n{{content}}\n以上", "# 題\nひとこと\n以上\n"],
    ["# {{title}}", "# 題\n\nひとこと\n"],
  ])("ファイルなし：テンプレート %j でもメモは1度だけ入る", async (template, body) => {
    const v = new MiniVault();
    const plan = buildPlan({ items: [], merge: false, title: "題", memo: "ひとこと", autoTitle: "auto", existingNames: [] });
    await executePlan(v, plan, { noteFolder: "", tags: [], created: null, order: "note-first", memo: "ひとこと", template });
    expect(text(v, "題.md")).toBe(`---\n{}\n---\n${body}`);
  });

  it("テンプレートと単位ごとの created を使う", async () => {
    const v = new MiniVault();
    v.sources.set("a", "img");
    const plan = buildPlan({ items: [{ id: "a", name: "p.png", mime: "", size: 3 }], merge: false, title: "", autoTitle: "auto", existingNames: [] });
    await executePlan(v, plan, {
      noteFolder: "",
      tags: ["x"],
      created: "now",
      createdFor: async (u) => `orig-${u.itemIds.join()}`,
      order: "note-first",
      template: "# {{title}}\n{{content}}\nfrom {{source}}",
      sourceNames: () => ["p.png"],
      formatDate: () => "D",
    });
    expect(text(v, "p.md")).toBe('---\n{"tags":["x"],"created":"orig-a"}\n---\n# p\n![[att/p.png]]\nfrom p.png\n');
  });

  it("取り込む Markdown の相対参照を添付にして書き換える。読めないものは残す", async () => {
    const v = new MiniVault();
    v.sources.set("m", "---\nk: 1\n---\n![図](img/a.png) ![](missing.png)");
    v.relative.set("img/a.png", "PNG");
    const plan = buildPlan({ items: [{ id: "m", name: "メモ.md", mime: "", size: 9 }], merge: false, title: "", autoTitle: "auto", existingNames: [] });
    const r = await executePlan(v, plan, { noteFolder: "", tags: [], created: null, order: "note-first", memo: "追記" });
    expect(r[0]!.ok).toBe(true);
    expect(text(v, "メモ.md")).toBe("---\n{}\n---\n---\nk: 1\n---\n追記\n\n![[att/a.png|図]] ![](missing.png)");
    expect(v.files.has("att/a.png")).toBe(true);
  });

  it("直接コピーできれば読み込まずに写す", async () => {
    const v = new MiniVault();
    v.copyMode = true;
    const plan = buildPlan({ items: [{ id: "a", name: "big.mov", mime: "", size: 3 }], merge: false, title: "", autoTitle: "auto", existingNames: [] });
    await executePlan(v, plan, { noteFolder: "", tags: [], created: null, order: "note-first" });
    expect(v.copied).toEqual(["a"]);
    expect(text(v, "att/big.mov")).toBe("copied");
  });
});

// ---- 画面 ----

function mkFile(name: string, content = "x", lastModified = 1000, type = ""): File {
  return new NodeFile([content], name, { type, lastModified }) as unknown as File;
}

const flush = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
};

function makePlugin(app: FakeApp, overrides: Partial<QuickDropSettings> = {}) {
  const i18n = new Translator("ja");
  const parent = new Component();
  parent.load();
  const plugin = {
    app,
    i18n,
    t: i18n.t,
    settings: { ...DEFAULT_SETTINGS, ...overrides },
    devLog: {},
    creationOrder: "note-first" as const,
    pending: new PendingStore(false),
    noteFolder: () => resolveNoteFolder(app as never, plugin.settings.noteFolder),
    addChild: (c: Component) => parent.addChild(c),
    removeChild: (c: Component) => parent.removeChild(c),
    notifyInjectionFailed: () => undefined,
    openSettings: () => undefined,
    saveSettings: async () => undefined,
  };
  return { plugin, parent };
}

function mount(plugin: ReturnType<typeof makePlugin>["plugin"], parent: Component) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const panel = new DropPanel(plugin as never, host, { openFile: async () => undefined } as never, "prepend");
  parent.addChild(panel as never);
  return { host, panel };
}

function drop(target: HTMLElement, data: { files?: File[]; types: string[]; get?: Record<string, string>; dirs?: File[][] }) {
  const e = new Event("drop", { bubbles: true, cancelable: true });
  const items = [
    ...(data.files ?? []).map((f) => ({ kind: "file", getAsFile: () => f, webkitGetAsEntry: () => ({ isDirectory: false }) })),
    ...(data.dirs ?? []).map((files) => ({
      kind: "file",
      getAsFile: () => null,
      webkitGetAsEntry: () => dirEntry(files),
    })),
  ];
  Object.defineProperty(e, "dataTransfer", {
    value: { types: data.types, items, files: data.files ?? [], getData: (t: string) => data.get?.[t] ?? "", dropEffect: "none" },
  });
  target.dispatchEvent(e);
}

function dirEntry(files: File[]) {
  const entries = [
    ...files.map((f) => ({ name: f.name, isFile: true, isDirectory: false, file: (ok: (f: File) => void) => ok(f) })),
    { name: ".DS_Store", isFile: true, isDirectory: false, file: (ok: (f: File) => void) => ok(mkFile(".DS_Store")) },
  ];
  return {
    isDirectory: true,
    createReader: () => {
      let done = false;
      return {
        readEntries: (ok: (e: unknown[]) => void) => {
          const batch = done ? [] : entries;
          done = true;
          ok(batch);
        },
      };
    },
  };
}

beforeEach(() => {
  notices.length = 0;
  modals.length = 0;
  document.body.innerHTML = "";
});

describe("画面：保留リストはタブが変わっても残る", () => {
  it("部品が外れても、新しい部品に同じ一覧と入力中の内容が戻る", () => {
    const app = new FakeApp();
    const { plugin, parent } = makePlugin(app);
    const a = mount(plugin, parent);
    drop(a.host.querySelector(".quick-drop-zone")!, { files: [mkFile("a.png")], types: ["Files"] });
    const memo = a.host.querySelector("textarea")!;
    memo.value = "下書き";
    memo.dispatchEvent(new Event("input"));
    parent.removeChild(a.panel as never);
    expect(a.host.querySelector(".quick-drop-panel")).toBeNull();

    const b = mount(plugin, parent);
    expect(b.host.querySelectorAll(".quick-drop-item")).toHaveLength(1);
    expect(b.host.querySelector("textarea")!.value).toBe("下書き");
  });
});

describe("画面：文字・リンク・フォルダ・貼り付け", () => {
  it("ブラウザーからのリンクのドロップを受け、ノートの本文にする", async () => {
    const app = new FakeApp();
    const { plugin, parent } = makePlugin(app);
    const { host } = mount(plugin, parent);
    drop(host.querySelector(".quick-drop-zone")!, { types: ["text/uri-list", "text/plain"], get: { "text/uri-list": "https://example.com/page" } });
    expect(host.querySelector(".quick-drop-item .quick-drop-badge")!.textContent).toBe("リンク");
    host.querySelector<HTMLButtonElement>(".mod-cta")!.click();
    await flush();
    expect(app.text("example.com page.md")).toContain("https://example.com/page");
  });

  it("フォルダの中のファイルを取り込み、隠しファイルは除く", async () => {
    const app = new FakeApp();
    const { plugin, parent } = makePlugin(app);
    const { host } = mount(plugin, parent);
    drop(host.querySelector(".quick-drop-zone")!, { types: ["Files"], dirs: [[mkFile("a.png"), mkFile("b.pdf")]] });
    await flush();
    expect([...host.querySelectorAll(".quick-drop-item-name")].map((e) => e.textContent)).toEqual(["a.png", "b.pdf"]);
  });

  it("画像の貼り付けは日時の名前で一覧に入り、入力欄への文字の貼り付けは邪魔しない", () => {
    const app = new FakeApp();
    const { plugin, parent } = makePlugin(app);
    const { host } = mount(plugin, parent);
    const paste = (target: HTMLElement, files: File[], plain = "") => {
      const e = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(e, "clipboardData", { value: { files, getData: (t: string) => (t === "text/plain" ? plain : "") } });
      target.dispatchEvent(e);
      return e;
    };
    paste(host.querySelector(".quick-drop-zone")!, [mkFile("image.png", "png", 1, "image/png")]);
    expect(host.querySelector(".quick-drop-item-name")!.textContent).toMatch(/^Pasted image \d{14}\.png$/);
    const e = paste(host.querySelector<HTMLInputElement>(".quick-drop-title-wrap input")!, [], "題");
    expect(e.defaultPrevented).toBe(false);
    const e2 = paste(host.querySelector(".quick-drop-zone")!, [], "メモ書き");
    expect(e2.defaultPrevented).toBe(true);
    expect(host.querySelectorAll(".quick-drop-item")).toHaveLength(2);
  });

  it("別のタブの部品で起きた貼り付けは受けない", () => {
    const app = new FakeApp();
    const { plugin, parent } = makePlugin(app);
    mount(plugin, parent);
    const other = document.body.appendChild(document.createElement("div"));
    const e = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "clipboardData", { value: { files: [mkFile("a.png")], getData: () => "" } });
    other.dispatchEvent(e);
    expect(plugin.pending.entries).toHaveLength(0);
  });
});

describe("画面：メモと Vault 内の重複", () => {
  it("メモはノートの先頭に入る", async () => {
    const app = new FakeApp();
    const { plugin, parent } = makePlugin(app, { writeCreated: false });
    const { host } = mount(plugin, parent);
    drop(host.querySelector(".quick-drop-zone")!, { files: [mkFile("a.png")], types: ["Files"] });
    host.querySelector("textarea")!.value = "ひとこと";
    host.querySelector<HTMLButtonElement>(".mod-cta")!.click();
    await flush();
    expect(app.text("a.md")).toBe("---\n{}\n---\nひとこと\n\n![[a.png]]\n");
  });

  it("同じ中身が Vault にあれば尋ね、「Vaultにあるファイルを使う」なら複製しない", async () => {
    const app = new FakeApp();
    app.addFolder("old");
    app.addFile("old/写真.png", new TextEncoder().encode("same").buffer);
    const { plugin, parent } = makePlugin(app, { writeCreated: false });
    const { host } = mount(plugin, parent);
    drop(host.querySelector(".quick-drop-zone")!, { files: [mkFile("new.png", "same")], types: ["Files"] });
    host.querySelector<HTMLButtonElement>(".mod-cta")!.click();
    await flush();
    const modal = modals.at(-1)!;
    expect(modal.contentEl.textContent).toContain("new.png → old/写真.png");
    [...modal.contentEl.querySelectorAll("button")].find((b) => b.textContent === "Vaultにあるファイルを使う")!.click();
    await flush();
    expect(app.text("new.md")).toContain("![[写真.png]]");
    expect([...app.files.keys()].filter((k) => k.startsWith("att/"))).toEqual([]);
  });
});
