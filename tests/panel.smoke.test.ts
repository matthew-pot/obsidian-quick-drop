// @vitest-environment jsdom
// 画面部品の通し試験（模型のObsidianの上で）。12.3の実機テストの一部を、先に機械で確かめる。

import { beforeEach, describe, expect, it } from "vitest";
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { Component, FakeApp, modals, notices, Platform, TFile } from "./obsidian-mock";
import { Translator } from "../src/i18n";
import { DEFAULT_SETTINGS, type QuickDropSettings } from "../src/settings";
import { DropPanel } from "../src/ui/panel";
import { NewTabInjector } from "../src/ui/injector";
import { resolveNoteFolder } from "../src/run/obsidianPort";
import { PendingStore } from "../src/ui/pending";

function fakePlugin(app: FakeApp, overrides: Partial<QuickDropSettings> = {}) {
  const i18n = new Translator("ja");
  const parent = new Component();
  parent.load();
  const plugin = {
    app,
    i18n,
    t: i18n.t,
    settings: { ...DEFAULT_SETTINGS, ...overrides },
    devLog: {},
    creationOrder: "attachments-first" as const,
    pending: new PendingStore(overrides.mergeDefault ?? false),
    saved: 0,
    saveSettings: async () => void plugin.saved++,
    noteFolder: () => resolveNoteFolder(app as never, plugin.settings.noteFolder),
    addChild: (c: Component) => parent.addChild(c),
    removeChild: (c: Component) => parent.removeChild(c),
    notifyInjectionFailed: () => notices.push("inject-failed"),
    settingsOpened: 0,
    openSettings: () => void plugin.settingsOpened++,
  };
  return { plugin, parent };
}

function mkFile(name: string, content = "x", lastModified = 1000, type = ""): File {
  return new NodeFile([content], name, { type, lastModified }) as unknown as File;
}

function fileDrag(type: string, files: File[], extra: Partial<{ folders: number; types: string[] }> = {}) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const items = [
    ...files.map((f) => ({ kind: "file", getAsFile: () => f, webkitGetAsEntry: () => ({ isDirectory: false }) })),
    ...Array.from({ length: extra.folders ?? 0 }, () => ({ kind: "file", getAsFile: () => null, webkitGetAsEntry: () => ({ isDirectory: true }) })),
  ];
  Object.defineProperty(e, "dataTransfer", {
    value: { types: extra.types ?? ["Files"], items, files, dropEffect: "none" },
  });
  return e;
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

let app: FakeApp;
let host: HTMLElement;
let opened: TFile[];
let leaf: { openFile: (f: TFile) => Promise<void> };

function setup(overrides: Partial<QuickDropSettings> = {}) {
  app = new FakeApp();
  host = document.createElement("div");
  host.classList.add("view-content");
  host.appendChild(document.createElement("div")).classList.add("empty-state");
  document.body.appendChild(host);
  opened = [];
  leaf = { openFile: async (f) => void opened.push(f) };
  const { plugin, parent } = fakePlugin(app, overrides);
  const panel = new DropPanel(plugin as never, host, leaf as never, "prepend");
  parent.addChild(panel as never);
  const $ = <T extends HTMLElement>(sel: string) => host.querySelector(sel) as T;
  return { plugin, parent, panel, $ };
}

beforeEach(() => {
  notices.length = 0;
  modals.length = 0;
  document.body.innerHTML = "";
});

describe("新規タブの部品", () => {
  it("contentEl の先頭に入り、標準の中身を残す", () => {
    setup();
    expect(host.firstElementChild?.classList.contains("quick-drop-panel")).toBe(true);
    expect(host.querySelector(".empty-state")).not.toBeNull();
    expect(host.classList.contains("quick-drop-host")).toBe(true);
  });

  it("左下の歯車から設定を開く", () => {
    const { plugin, $ } = setup();
    const actions = $(".quick-drop-actions");
    const gear = $<HTMLButtonElement>(".quick-drop-settings");
    expect(actions.firstElementChild).toBe(gear);
    expect(gear.getAttribute("aria-label")).toBe("設定");
    gear.click();
    expect(plugin.settingsOpened).toBe(1);
  });

  it("外部ファイルのドラッグだけを横取りし、タブのドラッグには手を出さない", () => {
    const { $ } = setup();
    const zone = $(".quick-drop-zone");
    const tabDrag = fileDrag("dragover", [], { types: ["text/plain"] });
    zone.dispatchEvent(tabDrag);
    expect(tabDrag.defaultPrevented).toBe(false);
    const fd = fileDrag("dragover", [mkFile("a.png")]);
    zone.dispatchEvent(fd);
    expect(fd.defaultPrevented).toBe(true);
  });

  it("ドラッグ中の件数でマスクを予告し、離れたら戻す", () => {
    const { $ } = setup();
    const zone = $(".quick-drop-zone");
    zone.dispatchEvent(fileDrag("dragenter", [mkFile("a.png"), mkFile("b.png")]));
    expect($(".quick-drop-title-wrap").classList.contains("is-masked")).toBe(true);
    expect($(".quick-drop-zone").classList.contains("is-dragover")).toBe(true);
    zone.dispatchEvent(fileDrag("dragleave", []));
    expect($(".quick-drop-title-wrap").classList.contains("is-masked")).toBe(false);
  });

  it("無効化すると部品が外れる", () => {
    const { parent } = setup();
    parent.unload();
    expect(host.querySelector(".quick-drop-panel")).toBeNull();
    expect(host.classList.contains("quick-drop-host")).toBe(false);
  });
});

describe("ドロップから作成まで", () => {
  it("2件をまとめて1つのノートにし、タイトル・タグを付けて開く", async () => {
    const { $ } = setup();
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("photo.jpg", "img"), mkFile("会議.m4a", "aud")]));
    expect(host.querySelectorAll(".quick-drop-item")).toHaveLength(2);
    // まとめるオフ・2件 → マスク
    expect($<HTMLInputElement>(".quick-drop-title-wrap input").disabled).toBe(true);

    const merge = $<HTMLInputElement>(".quick-drop-merge input");
    merge.checked = true;
    merge.dispatchEvent(new Event("change"));
    expect($<HTMLInputElement>(".quick-drop-title-wrap input").disabled).toBe(false);

    $<HTMLInputElement>(".quick-drop-title-wrap input").value = "京都旅行";
    const tags = host.querySelectorAll<HTMLInputElement>(".quick-drop-field input")[1]!;
    tags.value = "#旅行 ＃2026年";
    tags.dispatchEvent(new Event("input"));
    $<HTMLButtonElement>(".mod-cta").click();
    await flush();

    expect(app.text("京都旅行.md")).toBe(
      '---\n{"tags":["旅行","2026年"],"created":"' + app.text("京都旅行.md")!.match(/"created":"([^"]+)"/)![1] + '"}\n---\n![[photo.jpg]]\n\n![[会議.m4a]]\n',
    );
    expect(app.text("att/photo.jpg")).toBeDefined();
    expect(host.querySelectorAll(".quick-drop-item")).toHaveLength(0);
    expect(notices).toContain("1件のノートを作成しました");
    expect(opened.map((f) => f.path)).toEqual(["京都旅行.md"]);
    // 全部成功したら入力を空に戻す
    expect($<HTMLInputElement>(".quick-drop-title-wrap input").value).toBe("");
    expect(tags.value).toBe("");
    expect(merge.checked).toBe(false);
  });

  it("分けて作ると各ファイル名がタイトルになり、2つ以上なら開かない", async () => {
    const { $ } = setup();
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png"), mkFile("b.pdf")]));
    $<HTMLInputElement>(".quick-drop-title-wrap input").value = "使われない";
    $<HTMLButtonElement>(".mod-cta").click();
    await flush();
    expect(app.text("a.md")).toContain("![[a.png]]");
    expect(app.text("b.md")).toContain("![[b.pdf]]");
    expect(app.files.has("使われない.md")).toBe(false);
    expect(notices).toContain("2件のノートを作成しました");
    expect(opened).toEqual([]);
  });

  it("重複・フォルダ・ファイルなしを通知する", () => {
    const { $ } = setup();
    const zone = $(".quick-drop-zone");
    zone.dispatchEvent(fileDrag("drop", [mkFile("a.png")]));
    zone.dispatchEvent(fileDrag("drop", [mkFile("a.png")], { folders: 1 }));
    expect(host.querySelectorAll(".quick-drop-item")).toHaveLength(1);
    expect(notices).toContain("一覧に既にある1件のファイルを飛ばしました");
    expect(notices).toContain("フォルダ1件を除きました");
    zone.dispatchEvent(fileDrag("drop", [], {}));
    expect(notices).toContain("追加できるものがドロップされませんでした");
  });

  it("無効なタグがあると作成ボタンを押せず、赤字で示す", () => {
    const { $ } = setup();
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png")]));
    const tags = host.querySelectorAll<HTMLInputElement>(".quick-drop-field input")[1]!;
    tags.value = "#ok #1984";
    tags.dispatchEvent(new Event("input"));
    expect($<HTMLButtonElement>(".mod-cta").disabled).toBe(true);
    expect($(".quick-drop-tag-error").textContent).toBe("使えないタグ：#1984");
  });

  it("iPhone・iPadでは、変換の確定（compositionend）直後のEnterでは作らず、次のEnterで作る", async () => {
    Platform.isIosApp = true;
    try {
      const { $ } = setup();
      $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png")]));
      const title = $<HTMLInputElement>(".quick-drop-title-wrap input");
      // WebKitの順序：compositionend の後に、isComposing が false の keydown が来る。
      title.dispatchEvent(new CompositionEvent("compositionend"));
      title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: false }));
      await flush();
      expect(app.files.has("a.md")).toBe(false);
      title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      await flush();
      expect(app.files.has("a.md")).toBe(true);
    } finally {
      Platform.isIosApp = false;
    }
  });

  it("iPhone・iPadでも、変換の確定から時間がたったEnterでは作る", async () => {
    Platform.isIosApp = true;
    try {
      const { $ } = setup();
      $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png")]));
      const title = $<HTMLInputElement>(".quick-drop-title-wrap input");
      const ended = new CompositionEvent("compositionend");
      Object.defineProperty(ended, "timeStamp", { value: ended.timeStamp - 2000 });
      title.dispatchEvent(ended);
      title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      await flush();
      expect(app.files.has("a.md")).toBe(true);
    } finally {
      Platform.isIosApp = false;
    }
  });

  it("デスクトップでは、変換の確定直後のEnterでも作る", async () => {
    const { $ } = setup();
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png")]));
    const title = $<HTMLInputElement>(".quick-drop-title-wrap input");
    title.dispatchEvent(new CompositionEvent("compositionend"));
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await flush();
    expect(app.files.has("a.md")).toBe(true);
  });

  it("変換中のEnterでは作らず、確定後のEnterで作る", async () => {
    const { $ } = setup();
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png")]));
    const title = $<HTMLInputElement>(".quick-drop-title-wrap input");
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true }));
    await flush();
    expect(app.files.has("a.md")).toBe(false);
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await flush();
    expect(app.files.has("a.md")).toBe(true);
  });

  it("連打しても重複して作らない", async () => {
    const { $ } = setup();
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png")]));
    const btn = $<HTMLButtonElement>(".mod-cta");
    btn.click();
    btn.click();
    btn.click();
    await flush();
    expect([...app.files.keys()].filter((k) => k.endsWith(".md"))).toEqual(["a.md"]);
  });

  it("一部が失敗すると、その分だけ理由付きで一覧に残り、取り消される", async () => {
    const { $ } = setup();
    app.failCreateBinary = (p) => p.includes("b.png");
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png"), mkFile("b.png"), mkFile("c.png")]));
    $<HTMLButtonElement>(".mod-cta").click();
    await flush();
    const rows = host.querySelectorAll(".quick-drop-item");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.classList.contains("is-error")).toBe(true);
    expect(rows[0]!.textContent).toContain("disk full");
    expect(app.files.has("a.md") && app.files.has("c.md")).toBe(true);
    expect(app.files.has("b.md")).toBe(false);
    expect(notices).toContain("3件中2件を作成、1件は失敗しました。理由は一覧に示しています。");
  });

  it("Markdownはノートとして取り込む", async () => {
    const { $ } = setup();
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("メモ.md", "---\ntitle: x\n---\n本文")]));
    $<HTMLButtonElement>(".mod-cta").click();
    await flush();
    expect(app.text("メモ.md")).toContain("本文");
    expect(app.files.has("att/メモ.md")).toBe(false);
  });

  it("設定の保存先フォルダが無ければ作る", async () => {
    const { $ } = setup({ noteFolder: "Inbox/Drops" });
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png")]));
    $<HTMLButtonElement>(".mod-cta").click();
    await flush();
    expect(app.files.has("Inbox/Drops/a.md")).toBe(true);
  });
});

describe("タイトルかメモだけで作成", () => {
  const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    el.value = value;
    el.dispatchEvent(new Event("input"));
  };

  it("タイトルかメモを入れるとボタンを押せる。空白やタグだけでは押せない", () => {
    const { $ } = setup();
    const btn = $<HTMLButtonElement>(".mod-cta");
    const title = $<HTMLInputElement>(".quick-drop-title-wrap input");
    expect(btn.disabled).toBe(true);
    type(title, "  ");
    expect(btn.disabled).toBe(true);
    type(host.querySelectorAll<HTMLInputElement>(".quick-drop-field input")[1]!, "#旅行");
    expect(btn.disabled).toBe(true);
    type(title, "題");
    expect(btn.disabled).toBe(false);
    type(title, "");
    type($<HTMLTextAreaElement>("textarea"), "メモ");
    expect(btn.disabled).toBe(false);
  });

  it("タイトルだけでEnterを押すと、タグ付きのノートを作って開き、入力を空に戻す", async () => {
    const { $ } = setup({ writeCreated: false });
    const title = $<HTMLInputElement>(".quick-drop-title-wrap input");
    type(title, "買い物");
    type(host.querySelectorAll<HTMLInputElement>(".quick-drop-field input")[1]!, "#家");
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await flush();
    expect(app.text("買い物.md")).toBe('---\n{"tags":["家"]}\n---\n');
    expect(opened.map((f) => f.path)).toEqual(["買い物.md"]);
    expect(title.value).toBe("");
    expect($<HTMLButtonElement>(".mod-cta").disabled).toBe(true);
  });

  it("メモだけなら最初の行がタイトルになり、連打しても1つだけ作る", async () => {
    const { $ } = setup({ writeCreated: false });
    type($<HTMLTextAreaElement>("textarea"), "牛乳を買う\n卵も");
    const btn = $<HTMLButtonElement>(".mod-cta");
    btn.click();
    btn.click();
    await flush();
    expect([...app.files.keys()].filter((k) => k.endsWith(".md"))).toEqual(["牛乳を買う.md"]);
    expect(app.text("牛乳を買う.md")).toBe("---\n{}\n---\n牛乳を買う\n卵も\n");
  });

  it("失敗したら理由を通知し、入力を残す", async () => {
    const { $ } = setup();
    app.vault.create = async () => {
      throw new Error("disk full");
    };
    const title = $<HTMLInputElement>(".quick-drop-title-wrap input");
    type(title, "題");
    $<HTMLButtonElement>(".mod-cta").click();
    await flush();
    expect(notices).toEqual(["ノートを作成できませんでした：disk full"]);
    expect(title.value).toBe("題");
    expect($<HTMLButtonElement>(".mod-cta").disabled).toBe(false);
  });
});

describe("5.7 ドロップしたらすぐ作成", () => {
  it("ドロップの直後に作り、入力したタイトルを使う", async () => {
    const { $ } = setup({ createOnDrop: true });
    $<HTMLInputElement>(".quick-drop-title-wrap input").value = "先に入れた題";
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png")]));
    await flush();
    expect(app.files.has("先に入れた題.md")).toBe(true);
  });

  it("まとめずに2件なら各ファイル名で作り、その旨を通知する", async () => {
    const { $ } = setup({ createOnDrop: true });
    $<HTMLInputElement>(".quick-drop-title-wrap input").value = "使われない";
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png"), mkFile("b.png")]));
    await flush();
    expect(app.files.has("a.md") && app.files.has("b.md")).toBe(true);
    expect(notices).toContain("まとめない設定のため、各ノートのタイトルはファイル名にしました");
  });

  it("タグが無効なら作らずに一覧に入れる", async () => {
    const { $ } = setup({ createOnDrop: true });
    const tags = host.querySelectorAll<HTMLInputElement>(".quick-drop-field input")[1]!;
    tags.value = "#a//b";
    $(".quick-drop-zone").dispatchEvent(fileDrag("drop", [mkFile("a.png")]));
    await flush();
    expect(app.files.has("a.md")).toBe(false);
    expect(host.querySelectorAll(".quick-drop-item")).toHaveLength(1);
    expect(notices).toContain("タグを直すとノートを作成できます");
  });
});

describe("撮影・録音の保存", () => {
  it("「使う」の時点でVaultに保存し、一覧には保存済みとして入る。作成で保存し直さない", async () => {
    const { panel, $ } = setup();
    await panel.saveCaptured(new NodeBlob(["rec"], { type: "audio/mp4" }) as unknown as Blob, "word.recording", "m4a");
    const saved = [...app.files.keys()].find((k) => k.startsWith("att/録音 "));
    expect(saved).toMatch(/^att\/録音 \d{4}-\d{2}-\d{2} \d{6}\.m4a$/);
    expect($(".quick-drop-item .quick-drop-badge").textContent).toBe("Vaultに保存済み");
    // 保存先はノートのフォルダを基準に決める（仮のノートのパスを渡す）
    expect(app.lastAttachmentSource.at(-1)).toBe("Quick Drop.md");

    $<HTMLButtonElement>(".mod-cta").click();
    await flush();
    const noteName = saved!.slice(4).replace(/\.m4a$/, ".md");
    expect(app.text(noteName)).toContain(`![[${saved!.slice(4)}]]`);
    expect([...app.files.keys()].filter((k) => k.startsWith("att/"))).toEqual([saved]);
  });

  it("保存済みの録音を×で外すとき、Vaultに残すか選べる", async () => {
    const { panel, $ } = setup();
    await panel.saveCaptured(new NodeBlob(["rec"], { type: "audio/mp4" }) as unknown as Blob, "word.recording", "m4a");
    $<HTMLButtonElement>(".quick-drop-item-remove").click();
    await flush();
    const modal = modals.at(-1)!;
    const keep = [...modal.contentEl.querySelectorAll("button")].find((b) => b.textContent === "Vaultに残す")!;
    keep.click();
    await flush();
    expect(host.querySelectorAll(".quick-drop-item")).toHaveLength(0);
    expect([...app.files.keys()].some((k) => k.startsWith("att/録音 "))).toBe(true);
  });
});

describe("10.2 差し込み", () => {
  it("何度呼んでも1つだけ入り、タブの内容が変わると外す", () => {
    const app = new FakeApp();
    const { plugin } = fakePlugin(app);
    const contentEl = document.createElement("div");
    document.body.appendChild(contentEl);
    const leafObj: { view: { leaf?: unknown; contentEl: HTMLElement } } = { view: { contentEl } };
    leafObj.view.leaf = leafObj;
    const leaves = [leafObj];
    (plugin.app as unknown as { workspace: unknown }).workspace = { getLeavesOfType: () => leaves };
    const injector = new NewTabInjector(plugin as never);
    injector.sync();
    injector.sync();
    injector.sync();
    expect(contentEl.querySelectorAll(".quick-drop-panel")).toHaveLength(1);
    expect(injector.count).toBe(1);

    // タブでノートを開いた（ビューが変わった）
    leafObj.view = { contentEl: document.createElement("div") };
    leaves.length = 0;
    injector.sync();
    expect(injector.count).toBe(0);
    expect(contentEl.querySelectorAll(".quick-drop-panel")).toHaveLength(0);
  });

  it("contentEl が無ければ差し込みをやめ、一度だけ通知する", () => {
    const app = new FakeApp();
    const { plugin } = fakePlugin(app);
    const leafObj: { view: { leaf?: unknown } } = { view: {} };
    leafObj.view.leaf = leafObj;
    (plugin.app as unknown as { workspace: unknown }).workspace = { getLeavesOfType: () => [leafObj] };
    const injector = new NewTabInjector(plugin as never);
    injector.sync();
    injector.sync();
    expect(injector.injectionFailed).toBe(true);
    expect(notices.filter((n) => n === "inject-failed")).toHaveLength(1);
  });
});

describe("8章 多言語", () => {
  it("英語の単数・複数、日本語は1形、欠けたキーは英語で補う", () => {
    const en = new Translator("en");
    expect(en.t("notice.created", { count: 1 })).toBe("Created 1 note");
    expect(en.t("notice.created", { count: 3 })).toBe("Created 3 notes");
    const fr = new Translator("fr");
    expect(fr.t("notice.created", { count: 0 })).toBe("0 note créée");
    expect(new Translator("ja").t("notice.created", { count: 3 })).toBe("3件のノートを作成しました");
    expect(new Translator("pt").t("button.create")).toBe("Create note");
  });
});

describe("失敗の理由の多言語化", () => {
  it("保存済みの録音が消えていたら、利用者の言語で理由を示す", async () => {
    const { panel, $ } = setup();
    await panel.saveCaptured(new NodeBlob(["rec"], { type: "audio/mp4" }) as unknown as Blob, "word.recording", "m4a");
    const saved = [...app.files.keys()].find((k) => k.startsWith("att/録音 "))!;
    app.remove(saved);
    $<HTMLButtonElement>(".mod-cta").click();
    await flush();
    expect($(".quick-drop-item-error").textContent).toBe(`ファイルが見つかりません：${saved}`);
  });
});
