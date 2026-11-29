// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { FakeApp } from "./obsidian-mock";
import { buildPlan } from "../src/plan/plan";
import { errorMessage, executePlan, type VaultPort } from "../src/run/execute";
import { ObsidianPort, resolveNoteFolder, saveCapture, namesInFolder } from "../src/run/obsidianPort";
import { DEFAULT_SETTINGS, sanitizeSettings } from "../src/settings";

describe("設定の読み込み", () => {
  it("壊れた値は既定に戻し、正しい値は残す", () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    const s = sanitizeSettings({ openAfter: "x", bulkThreshold: -3, largeFileMbMobile: "7.9", autoTitleFormat: " ", noteFolder: " In ", createOnDrop: "yes" });
    expect(s).toMatchObject({ openAfter: "single", bulkThreshold: 20, largeFileMbMobile: 7, autoTitleFormat: "YYYY-MM-DD HHmm", noteFolder: "In", createOnDrop: false });
  });
});

describe("実行", () => {
  it("取り込むMarkdownの先頭のBOMを除く", async () => {
    const app = new FakeApp();
    const src = { text: async () => "﻿---\ntitle: x\n---\n本文", arrayBuffer: async () => new ArrayBuffer(0) } as unknown as File;
    const port = new ObsidianPort(app as never, () => src);
    const plan = buildPlan({ items: [{ id: "1", name: "m.md", mime: "", size: 1 }], merge: false, title: "", autoTitle: "t", existingNames: [] });
    const r = await executePlan(port as VaultPort, plan, { noteFolder: "", tags: [], created: null, order: "note-first" });
    expect(r[0]!.ok).toBe(true);
    expect(app.text("m.md")!.includes("﻿")).toBe(false);
  });

  it("note-first では実在するノートのパスで添付の保存先を決める", async () => {
    const app = new FakeApp();
    const src = { arrayBuffer: async () => new ArrayBuffer(3) } as unknown as File;
    const port = new ObsidianPort(app as never, () => src);
    const plan = buildPlan({ items: [{ id: "1", name: "p.png", mime: "", size: 3 }], merge: false, title: "", autoTitle: "t", existingNames: [] });
    await executePlan(port as VaultPort, plan, { noteFolder: "A/B", tags: [], created: null, order: "note-first" });
    expect(app.lastAttachmentSource).toEqual(["A/B/p.md"]);
    expect(app.files.has("A/B/p.md")).toBe(true);
  });

  it("errorMessage は Error 以外の message も拾う", () => {
    expect(errorMessage({ message: "m" })).toBe("m");
    expect(errorMessage("s")).toBe("s");
  });

  it("拡張子を整えた結果が md になった添付は、拡張子なしで保存する", () => {
    const plan = buildPlan({ items: [{ id: "1", name: "a.m#d", mime: "", size: 1 }], merge: false, title: "", autoTitle: "t", existingNames: [] });
    expect(plan.units[0]!.attachments[0]).toMatchObject({ mode: "attachment", fileName: "a" });
  });
});

describe("保存先", () => {
  it("「/」はルートとして扱う", () => {
    const app = new FakeApp();
    app.addFile("x.md", "");
    expect(resolveNoteFolder(app as never, "/")).toBe("");
    expect(namesInFolder(app as never, "/")).toEqual(["x.md"]);
  });

  it("撮影・録音は、フォルダに既にあるファイルを基準に保存先を決める", async () => {
    const app = new FakeApp();
    app.addFolder("N");
    app.addFile("N/old.md", "");
    await saveCapture(app as never, "N", "r.m4a", new ArrayBuffer(1));
    expect(app.lastAttachmentSource).toEqual(["N/old.md"]);
    await saveCapture(app as never, "New/Sub", "r.m4a", new ArrayBuffer(1));
    expect(app.lastAttachmentSource.at(-1)).toBe("New/Sub/Quick Drop.md");
  });
});
