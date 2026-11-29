// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { notices } from "./obsidian-mock";
import { Translator } from "../src/i18n";
import { RecorderModal } from "../src/capture/recorder";

class FakeRecorder extends EventTarget {
  static last: FakeRecorder;
  static isTypeSupported = (m: string) => m === "audio/mp4";
  state = "inactive";
  mimeType: string;
  constructor(public stream: unknown, o?: { mimeType?: string }) {
    super();
    this.mimeType = o?.mimeType ?? "";
    FakeRecorder.last = this;
  }
  start() { this.state = "recording"; }
  data(size = 3) {
    const e = new Event("dataavailable") as Event & { data: Blob };
    e.data = new Blob(["x".repeat(size)]);
    this.dispatchEvent(e);
  }
  stop() { this.state = "inactive"; this.dispatchEvent(new Event("stop")); }
}
const tracks = { stopped: 0 };
const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };
const btn = (m: RecorderModal, text: string) =>
  [...m.contentEl.querySelectorAll("button")].find((b) => b.textContent === text) as HTMLButtonElement | undefined;

let used: Blob[]; let closed: number; let failSave = false;
function open() {
  used = []; closed = 0;
  const m = new RecorderModal({} as never, new Translator("ja"), async (b) => { if (failSave) throw new Error("x"); used.push(b); }, () => closed++);
  m.open();
  return m;
}
beforeEach(() => {
  notices.length = 0; tracks.stopped = 0; failSave = false;
  (window as unknown as Record<string, unknown>).MediaRecorder = FakeRecorder;
  Object.defineProperty(window.navigator, "mediaDevices", { configurable: true, value: {
    getUserMedia: async () => ({ getTracks: () => [{ stop: () => tracks.stopped++ }] }),
  } });
  URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn();
});

describe("録音", () => {
  it("録音→停止→使う で保存して閉じ、マイクを止める。形式は audio/mp4 を選ぶ", async () => {
    const m = open(); await m.startRecording();
    expect(FakeRecorder.last.mimeType).toBe("audio/mp4");
    FakeRecorder.last.data(); btn(m, "停止")!.click(); await flush();
    btn(m, "使う")!.click(); await flush();
    expect(used).toHaveLength(1); expect(used[0]!.type).toBe("audio/mp4");
    expect(closed).toBe(1); expect(tracks.stopped).toBe(1);
  });
  it("連続して開始しても録音は1つだけ", async () => {
    const m = open(); const a = m.startRecording(); const b = m.startRecording(); await a; await b;
    expect(tracks.stopped).toBe(0);
    m.forceClose(); expect(tracks.stopped).toBe(1);
  });
  it("録音中に閉じようとすると確かめ、「戻る」で続き、「破棄する」で保存せず閉じる", async () => {
    const m = open(); await m.startRecording(); FakeRecorder.last.data();
    m.close(); expect(closed).toBe(0); expect(FakeRecorder.last.state).toBe("recording");
    btn(m, "戻る")!.click(); expect(btn(m, "停止")).toBeDefined();
    m.close(); btn(m, "破棄する")!.click(); await flush();
    expect(closed).toBe(1); expect(used).toHaveLength(0); expect(tracks.stopped).toBe(1);
  });
  it("操作以外で止まったら、そこまでの分を自動で保存する", async () => {
    const m = open(); await m.startRecording(); FakeRecorder.last.data();
    FakeRecorder.last.stop(); await flush();
    expect(used).toHaveLength(1); expect(closed).toBe(1);
    expect(notices).toContain("録音が止まりました。そこまでの分を保存しました。");
  });
  it("保存に失敗したら閉じず、もう一度「使う」を押せる", async () => {
    const m = open(); await m.startRecording(); FakeRecorder.last.data();
    btn(m, "停止")!.click(); await flush();
    failSave = true; btn(m, "使う")!.click(); await flush();
    expect(closed).toBe(0); expect(btn(m, "使う")!.disabled).toBe(false);
    failSave = false; btn(m, "使う")!.click(); await flush();
    expect(used).toHaveLength(1); expect(closed).toBe(1);
  });
  it("空の録音は「使う」を押せない", async () => {
    const m = open(); await m.startRecording();
    btn(m, "停止")!.click(); await flush();
    expect(btn(m, "使う")!.disabled).toBe(true);
    m.close(); expect(closed).toBe(1);
  });
  it("録り直すと前の録音を捨てて新しく録る", async () => {
    const m = open(); await m.startRecording(); FakeRecorder.last.data(5);
    btn(m, "停止")!.click(); await flush();
    btn(m, "録り直す")!.click(); await flush(); FakeRecorder.last.data(2);
    btn(m, "停止")!.click(); await flush(); btn(m, "使う")!.click(); await flush();
    expect(used[0]!.size).toBe(2);
  });
});
