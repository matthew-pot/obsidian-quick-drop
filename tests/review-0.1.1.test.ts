// @vitest-environment jsdom
// 0.1.1（コミュニティレビューの警告への対応）で書き換えた部分の回帰試験。

import { describe, expect, it } from "vitest";
import type { Setting } from "obsidian";
import { mockApi, Setting as MockSetting } from "./obsidian-mock";
import { Translator } from "../src/i18n";
import { sanitizeBase, sanitizeExtension } from "../src/plan/names";
import { parseTags } from "../src/plan/tags";
import { errorMessage } from "../src/run/execute";
import { DEFAULT_SETTINGS, QuickDropSettingTab, type QuickDropSettings } from "../src/settings";
import { formatNow } from "../src/time";

describe("名前の制御文字（\\p{Cc} への書き換え）", () => {
  it("U+0000〜U+001F と U+007F は従来どおり「-」になる", () => {
    for (let c = 0; c <= 0x1f; c++) {
      expect(sanitizeBase(`a${String.fromCharCode(c)}b`, "auto")).toBe("a-b");
    }
    expect(sanitizeBase("a\u007fb", "auto")).toBe("a-b");
  });
  it("U+0080〜U+009F（C1 制御文字）も「-」になる（0.1.1 で追加）", () => {
    expect(sanitizeBase("a\u0080b\u009fc", "auto")).toBe("a-b-c");
  });
  it("制御文字でない文字はそのまま", () => {
    expect(sanitizeBase("日本語 é ü ß 한국어", "auto")).toBe("日本語 é ü ß 한국어");
  });
  it("拡張子からは取り除く", () => {
    expect(sanitizeExtension("p\u0000n\u0085g")).toBe("png");
  });
});

describe("タグの区切り（全角空白を \\u3000 と書いた）", () => {
  it("全角空白で区切る", () => {
    expect(parseTags("a　b　c").tags).toEqual(["a", "b", "c"]);
  });
});

describe("errorMessage（型アサーションを外した）", () => {
  it("message が文字列のときだけ使う", () => {
    expect(errorMessage(new Error("e"))).toBe("e");
    expect(errorMessage({ message: "m" })).toBe("m");
    expect(errorMessage({ message: 1 })).toBe("[object Object]");
    expect(errorMessage(null)).toBe("null");
  });
});

describe("formatNow（moment の呼び出しを1か所に）", () => {
  it("moment の書式で今の時刻を返す", () => {
    expect(formatNow("YYYY")).toBe(String(new Date().getFullYear()));
    expect(formatNow("YYYY-MM-DD HHmm")).toMatch(/^\d{4}-\d{2}-\d{2} \d{4}$/);
  });
});

// ---- 設定画面 ----

type FakeSetting = Setting & {
  name: string;
  desc: string;
  controls: { kind: string; control: { value: unknown; change: (v: unknown) => unknown } }[];
};

function makeTab(settings: Partial<QuickDropSettings> = {}) {
  const plugin = {
    settings: { ...DEFAULT_SETTINGS, ...settings },
    t: new Translator("en").t,
    saved: 0,
    async saveSettings() {
      this.saved++;
    },
  };
  const app = { vault: { getAllFolders: () => [] } };
  const tab = new QuickDropSettingTab(app as never, plugin as never);
  return { tab, plugin };
}

/** display() で描かれた行 */
function displayed(tab: QuickDropSettingTab): FakeSetting[] {
  return (tab.containerEl as unknown as { __settings?: FakeSetting[] }).__settings ?? [];
}

/** getSettingDefinitions() の各行を render で描いたもの（visible が false の行は除く） */
function declared(tab: QuickDropSettingTab, SettingCtor: new () => FakeSetting): FakeSetting[] {
  const out: FakeSetting[] = [];
  for (const def of tab.getSettingDefinitions()) {
    const d = def as { name: string; visible?: () => boolean; render: (s: Setting) => void };
    if (d.visible && !d.visible()) continue;
    const s = new SettingCtor();
    d.render(s);
    expect(s.name).toBe(d.name);
    out.push(s);
  }
  return out;
}

const nameOf = (tab: QuickDropSettingTab, i: number) => (tab.getSettingDefinitions()[i] as { name: string }).name;

const shape = (rows: FakeSetting[]) =>
  rows.map((r) => ({ name: r.name, desc: r.desc, controls: r.controls.map((c) => [c.kind, c.control.value]) }));

describe("設定画面：getSettingDefinitions() と display()", () => {
  it("両者は同じ行（名前・説明・部品・値）を出す", () => {
    for (const writeCreated of [true, false]) {
      const { tab } = makeTab({ writeCreated });
      tab.display();
      const a = shape(displayed(tab));
      const b = shape(declared(tab, MockSetting as unknown as new () => FakeSetting));
      expect(b).toEqual(a);
      expect(a.length).toBe(writeCreated ? 15 : 13);
    }
  });

  it("全行に名前と説明があり、名前は重複しない", () => {
    const { tab } = makeTab();
    const defs = tab.getSettingDefinitions() as { name: string; desc?: string }[];
    expect(defs).toHaveLength(15);
    for (const d of defs) {
      expect(d.name).not.toBe("");
      expect(d.desc ?? "").not.toBe("");
    }
    expect(new Set(defs.map((d) => d.name)).size).toBe(defs.length);
  });

  it("「created を書く」を切り替えると、1.13 以降は refreshDomState()、それより前は描き直す", async () => {
    for (const atLeast113 of [true, false]) {
      mockApi.atLeast113 = atLeast113;
      const { tab, plugin } = makeTab({ writeCreated: true });
      tab.display();
      const created = displayed(tab).find((r) => r.name === nameOf(tab, 6))!;
      await created.controls[0]!.control.change(false);
      expect(plugin.settings.writeCreated).toBe(false);
      expect(plugin.saved).toBe(1);
      const formatDef = tab.getSettingDefinitions()[7] as { visible?: () => boolean };
      expect(formatDef.visible?.()).toBe(false);
      // 「created に使う日時」も created を書くときだけ出す
      expect((tab.getSettingDefinitions()[8] as { visible?: () => boolean }).visible?.()).toBe(false);
      const refreshed = (tab as unknown as { refreshed: number }).refreshed;
      if (atLeast113) {
        expect(refreshed).toBe(1);
      } else {
        expect(refreshed).toBe(0);
        // 描き直した結果の行（直近の display() の分）に「created の書式」が無い
        const formatName = nameOf(tab, 7);
        const rows = displayed(tab);
        expect(rows).toHaveLength(15 + 13);
        expect(rows.slice(15).some((r) => r.name === formatName)).toBe(false);
        expect(rows.slice(0, 15).some((r) => r.name === formatName)).toBe(true);
      }
    }
    mockApi.atLeast113 = false;
  });

  it("数値の行は 1 以上の数だけ保存する", async () => {
    const { tab, plugin } = makeTab();
    tab.display();
    const bulk = displayed(tab).at(-1)!;
    await bulk.controls[0]!.control.change("0");
    expect(plugin.saved).toBe(0);
    await bulk.controls[0]!.control.change("7.8");
    expect(plugin.settings.bulkThreshold).toBe(7);
    expect(plugin.saved).toBe(1);
  });

  it("保存に失敗しても、変更の通知は Promise を返さず、失敗は記録される（0.1.4）", async () => {
    const { tab, plugin } = makeTab();
    plugin.saveSettings = async () => {
      throw new Error("disk full");
    };
    const errors: unknown[][] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => void unhandled.push(e);
    process.on("unhandledRejection", onUnhandled);
    try {
      tab.display();
      for (const row of displayed(tab)) {
        const ret = row.controls[0]!.control.change(row.controls[0]!.kind === "toggle" ? true : "5");
        expect(ret).toBeUndefined();
      }
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      console.error = original;
      process.off("unhandledRejection", onUnhandled);
    }
    expect(unhandled).toEqual([]);
    expect(errors.length).toBeGreaterThan(0);
    expect(String(errors[0]![0])).toContain("could not save settings");
  });
});
