// 4.5 録音。「使う」を押した時点でVaultに保存する（保存は onUse の側）。

import { Modal, Notice, type App } from "obsidian";
import type { Translator } from "../i18n";
import { errorMessage } from "../run/execute";
import { mediaErrorKind, pickRecordingMime, stopStream } from "./media";

type State = "idle" | "recording" | "recorded";

export class RecorderModal extends Modal {
  private state: State = "idle";
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private blob: Blob | null = null;
  private blobUrl: string | null = null;
  private saved = false;
  private userStopped = false;
  private startedAt = 0;
  private ticker: number | null = null;
  private confirmingDiscard = false;
  private forced = false;
  private starting = false;
  private busy = false;

  private statusEl!: HTMLElement;
  private timeEl!: HTMLElement;
  private audioEl!: HTMLAudioElement;
  private buttonsEl!: HTMLElement;

  constructor(
    app: App,
    private readonly i18n: Translator,
    private readonly onUse: (blob: Blob) => Promise<void>,
    private readonly onClosed?: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { t } = this.i18n;
    this.setTitle(t("recorder.title"));
    const el = this.contentEl;
    el.addClass("quick-drop-capture");
    this.statusEl = el.createDiv({ cls: "quick-drop-capture-status" });
    this.timeEl = el.createDiv({ cls: "quick-drop-time", text: "0:00" });
    this.audioEl = el.createEl("audio", { cls: "quick-drop-audio", attr: { controls: "" } });
    this.audioEl.hide();
    this.buttonsEl = el.createDiv({ cls: "modal-button-container" });
    this.render();
  }

  /** 4.5：録音を始める（コマンド「音声を録音」からも呼ぶ）。 */
  async startRecording(): Promise<void> {
    if (this.starting || this.busy || this.state === "recording") return;
    const { t } = this.i18n;
    const win = this.contentEl.win;
    const mediaDevices = win.navigator.mediaDevices;
    const Recorder = (win as unknown as { MediaRecorder?: typeof MediaRecorder }).MediaRecorder;
    if (!mediaDevices?.getUserMedia || !Recorder) {
      this.statusEl.setText(t("recorder.unavailable"));
      if (this.blobUrl) this.audioEl.show();
      return;
    }

    this.starting = true;
    this.render();
    let stream: MediaStream;
    try {
      stream = await mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      this.starting = false;
      this.statusEl.setText(t(mediaErrorKind(e) === "denied" ? "recorder.denied" : "recorder.unavailable"));
      if (this.blobUrl) this.audioEl.show();
      this.render();
      return;
    }

    this.starting = false;
    if (!this.contentEl.isConnected || this.forced) {
      stopStream(stream);
      return;
    }

    stopStream(this.stream);
    this.stream = stream;
    const mime = pickRecordingMime((m) => Recorder.isTypeSupported(m));
    this.recorder = new Recorder(this.stream, mime ? { mimeType: mime } : undefined);
    this.chunks = [];
    this.blob = null;
    this.saved = false;
    this.userStopped = false;
    this.recorder.addEventListener("dataavailable", (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    });
    this.recorder.addEventListener("stop", () => void this.onRecorderStop(mime));
    // 1秒ごとにデータを受け取る。途中で止まっても、そこまでの分が残る
    this.recorder.start(1000);
    this.startedAt = Date.now();
    this.state = "recording";
    this.clearTicker();
    this.ticker = win.setInterval(() => this.updateTime(), 250);
    this.timeEl.setText("0:00");
    this.statusEl.setText("");
    this.render();
  }

  private async onRecorderStop(requestedMime: string | undefined): Promise<void> {
    this.clearTicker();
    stopStream(this.stream);
    this.stream = null;
    if (this.forced || !this.contentEl.isConnected) {
      this.chunks = [];
      return;
    }
    const type = this.recorder?.mimeType || requestedMime || "audio/webm";
    this.blob = new Blob(this.chunks, { type });
    this.chunks = [];
    this.state = "recorded";
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
    this.blobUrl = URL.createObjectURL(this.blob);
    if (this.audioEl) {
      this.audioEl.src = this.blobUrl;
      this.audioEl.show();
    }
    // 利用者が止めたのでなければ（バックグラウンドに回った等）、そこまでの分を保存する
    if (!this.userStopped && this.blob.size > 0 && !this.forced) {
      await this.use(true);
      return;
    }
    this.render();
  }

  private updateTime() {
    const sec = Math.floor((Date.now() - this.startedAt) / 1000);
    this.timeEl.setText(`${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`);
  }

  private clearTicker() {
    if (this.ticker !== null) this.contentEl.win.clearInterval(this.ticker);
    this.ticker = null;
  }

  private stop() {
    this.userStopped = true;
    if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
  }

  private async use(automatic = false): Promise<void> {
    const { t } = this.i18n;
    if (!this.blob || this.saved || this.busy || this.starting) return;
    this.busy = true;
    this.render();
    try {
      await this.onUse(this.blob);
      this.saved = true;
      if (automatic) new Notice(t("notice.recordingSaved"));
      this.close();
    } catch (e) {
      new Notice(t("notice.saveFailed", { error: errorMessage(e) }));
    } finally {
      this.busy = false;
      if (this.contentEl.isConnected && !this.forced) this.render();
    }
  }

  private render() {
    const { t } = this.i18n;
    const b = this.buttonsEl;
    if (!b) return;
    b.empty();
    const disabled = this.starting || this.busy;

    if (this.confirmingDiscard) {
      this.statusEl.setText(t("recorder.discard"));
      const backBtn = b.createEl("button", { text: t("recorder.discardNo") });
      backBtn.disabled = disabled;
      backBtn.addEventListener("click", () => {
        this.confirmingDiscard = false;
        this.statusEl.setText("");
        this.render();
      });
      const discardBtn = b.createEl("button", { cls: "mod-warning", text: t("recorder.discardYes") });
      discardBtn.disabled = disabled;
      discardBtn.addEventListener("click", () => {
        this.forced = true;
        this.close();
      });
      return;
    }

    if (this.state === "idle") {
      const startBtn = b.createEl("button", { cls: "mod-cta", text: t("recorder.start") });
      startBtn.disabled = disabled;
      startBtn.addEventListener("click", () => void this.startRecording());
    } else if (this.state === "recording") {
      this.timeEl.addClass("is-recording");
      const stopBtn = b.createEl("button", { cls: "mod-warning", text: t("recorder.stop") });
      stopBtn.disabled = disabled;
      stopBtn.addEventListener("click", () => this.stop());
    } else {
      this.timeEl.removeClass("is-recording");
      const againBtn = b.createEl("button", { text: t("recorder.again") });
      againBtn.disabled = disabled;
      againBtn.addEventListener("click", () => {
        this.audioEl.hide();
        void this.startRecording();
      });
      const useBtn = b.createEl("button", { cls: "mod-cta", text: t("recorder.use") });
      useBtn.disabled = disabled || (this.blob?.size ?? 0) === 0;
      useBtn.addEventListener("click", () => void this.use());
    }
  }

  /** 保存していない録音があるときは、閉じる前に破棄してよいか確かめる（Esc・背景のクリックも含む）。 */
  override close(): void {
    const unsaved = this.state === "recording" || (this.state === "recorded" && !this.saved && (this.blob?.size ?? 0) > 0);
    if (unsaved && !this.forced) {
      this.confirmingDiscard = true;
      this.render();
      return;
    }
    super.close();
  }

  /** プラグインの無効化時など、確かめずに閉じる。 */
  forceClose(): void {
    this.forced = true;
    super.close();
  }

  onClose(): void {
    this.forced = true;
    this.clearTicker();
    if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
    this.recorder = null;
    stopStream(this.stream);
    this.stream = null;
    if (this.blobUrl) URL.revokeObjectURL(this.blobUrl);
    this.blobUrl = null;
    this.chunks = [];
    this.blob = null;
    this.contentEl.empty();
    this.onClosed?.();
  }
}