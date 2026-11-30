// 4.4 デスクトップの撮影（静止画だけ、試験的）。モバイルは端末のカメラAppに任せる（panel.ts）。

import { Modal, Notice, type App } from "obsidian";
import type { Translator } from "../i18n";
import { errorMessage } from "../run/execute";
import { mediaErrorKind, stopStream } from "./media";

/** 映像が届かないとみなすまでの時間（暫定）。 */
const FRAME_TIMEOUT_MS = 2000;

export class CameraModal extends Modal {
  private stream: MediaStream | null = null;
  private photoUrl: string | null = null;
  private photo: Blob | null = null;
  private stillEl: HTMLImageElement | null = null;
  private timer: number | null = null;
  private shooting = false;
  private busy = false;

  constructor(
    app: App,
    private readonly i18n: Translator,
    private readonly onUse: (blob: Blob) => Promise<void>,
    private readonly onChooseFile: () => void,
    private readonly onClosed?: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    void this.start();
  }

  private clearFrameTimer(): void {
    if (this.timer !== null) {
      this.contentEl.win.clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private async start(): Promise<void> {
    const { t } = this.i18n;
    const el = this.contentEl;
    el.empty();
    el.addClass("quick-drop-capture");
    this.setTitle(t("camera.title"));
    el.createSpan({ cls: "quick-drop-badge", text: t("camera.experimental") });
    const status = el.createDiv({ cls: "quick-drop-capture-status", text: t("camera.starting") });
    const video = el.createEl("video", { cls: "quick-drop-video", attr: { autoplay: "", playsinline: "", muted: "" } });
    video.muted = true;
    const buttons = el.createDiv({ cls: "modal-button-container" });

    const mediaDevices = el.win.navigator.mediaDevices;
    if (!mediaDevices?.getUserMedia) {
      this.showProblem(status, video, buttons, t("camera.unavailable"));
      return;
    }
    try {
      this.stream = await mediaDevices.getUserMedia({ video: true, audio: false });
    } catch (e) {
      const kind = mediaErrorKind(e);
      this.showProblem(status, video, buttons, t(kind === "denied" ? "camera.denied" : "camera.unavailable"));
      return;
    }
    if (!this.contentEl.isConnected) {
      stopStream(this.stream);
      this.stream = null;
      return;
    }
    video.srcObject = this.stream;

    let gotFrame = false;
    const markFrame = () => {
      if (video.videoWidth > 0) gotFrame = true;
    };
    if ("requestVideoFrameCallback" in video) {
      video.requestVideoFrameCallback(() => {
        gotFrame = true;
      });
    }
    video.addEventListener("loadeddata", markFrame);
    video.addEventListener("timeupdate", markFrame);
    void video.play().catch(() => undefined);

    // macOS版では映像が届かないと報告されている（4.4）。届かなければファイル選択へ誘導する
    this.timer = el.win.setTimeout(() => {
      this.timer = null;
      markFrame();
      if (!gotFrame) {
        stopStream(this.stream);
        this.stream = null;
        this.showProblem(status, video, buttons, t("camera.noFrames"));
      }
    }, FRAME_TIMEOUT_MS);

    status.setText("");
    status.hide();
    this.renderLive(video, buttons);
  }

  private showProblem(status: HTMLElement, video: HTMLVideoElement, buttons: HTMLElement, text: string) {
    const { t } = this.i18n;
    this.stillEl?.remove();
    this.stillEl = null;
    video.hide();
    status.show();
    status.setText(text);
    buttons.empty();
    const choose = buttons.createEl("button", { cls: "mod-cta", text: t("camera.chooseInstead") });
    choose.addEventListener("click", () => {
      this.close();
      this.onChooseFile();
    });
  }

  private renderLive(video: HTMLVideoElement, buttons: HTMLElement) {
    const { t } = this.i18n;
    this.shooting = false;
    buttons.empty();
    const shoot = buttons.createEl("button", { cls: "mod-cta", text: t("camera.shoot") });
    shoot.addEventListener("click", () => {
      if (this.shooting || video.videoWidth === 0) return;
      this.shooting = true;
      shoot.disabled = true;
      // 撮影した画面の文書で作り、すぐ外す（画面には出さない）
      const canvas = this.contentEl.createEl("canvas");
      canvas.detach();
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext("2d")?.drawImage(video, 0, 0);
      canvas.toBlob(
        (blob) => {
          this.shooting = false;
          if (!this.contentEl.isConnected) return;
          if (!blob) {
            shoot.disabled = false;
            return;
          }
          this.clearFrameTimer();
          this.photo = blob;
          this.renderStill(video, buttons);
        },
        "image/jpeg",
        0.92,
      );
    });
  }

  private renderStill(video: HTMLVideoElement, buttons: HTMLElement) {
    const { t } = this.i18n;
    this.stillEl?.remove();
    if (this.photoUrl) URL.revokeObjectURL(this.photoUrl);
    this.photoUrl = URL.createObjectURL(this.photo!);
    video.hide();
    this.stillEl = this.contentEl.createEl("img", { cls: "quick-drop-still", attr: { src: this.photoUrl } });
    buttons.empty();
    const retake = buttons.createEl("button", { text: t("camera.retake") });
    const use = buttons.createEl("button", { cls: "mod-cta", text: t("camera.use") });
    retake.addEventListener("click", () => {
      if (this.busy) return;
      this.stillEl?.remove();
      this.stillEl = null;
      if (this.photoUrl) {
        URL.revokeObjectURL(this.photoUrl);
        this.photoUrl = null;
      }
      this.photo = null;
      video.show();
      this.renderLive(video, buttons);
    });
    use.addEventListener("click", () => void this.usePhoto(use, retake));
  }

  private async usePhoto(use: HTMLButtonElement, retake: HTMLButtonElement): Promise<void> {
    if (this.busy || !this.photo) return;
    const { t } = this.i18n;
    this.busy = true;
    use.disabled = true;
    retake.disabled = true;
    try {
      await this.onUse(this.photo);
      this.close();
    } catch (e) {
      new Notice(t("notice.saveFailed", { error: errorMessage(e) }));
      use.disabled = false;
      retake.disabled = false;
    } finally {
      this.busy = false;
    }
  }

  onClose(): void {
    this.clearFrameTimer();
    stopStream(this.stream);
    this.stream = null;
    if (this.photoUrl) URL.revokeObjectURL(this.photoUrl);
    this.photoUrl = null;
    this.photo = null;
    this.stillEl = null;
    this.contentEl.empty();
    this.onClosed?.();
  }
}