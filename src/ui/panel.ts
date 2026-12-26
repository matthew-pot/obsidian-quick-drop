// 3章の画面：ドロップゾーン、保留リスト、入力欄。新規タブにも専用タブにも同じ部品を載せる（10.1）。
// 保留リストと入力中の内容はプラグインの PendingStore に持ち、部品はそれを表示・操作するだけ。
// そのため部品が外れても（タブにノートを開いた、閉じた）リストは失われない。

import { Component, Menu, normalizePath, Notice, Platform, setIcon, type WorkspaceLeaf } from "obsidian";
import { CameraModal } from "../capture/camera";
import { convertHeicToJpeg, isHeic } from "../capture/heic";
import { extensionForMime } from "../capture/media";
import { RecorderModal } from "../capture/recorder";
import type QuickDropPlugin from "../main";
import { exifDateFromJpeg } from "../plan/exif";
import { formatSize, iconForKind } from "../plan/format";
import { classify, splitExtension } from "../plan/kinds";
import { joinName, makeName } from "../plan/names";
import { buildPlan, fingerprint, hasNoteText, isTitleMasked, largeItems, type PlanItem, type PlannedUnit } from "../plan/plan";
import { parseTags, pushRecentTags } from "../plan/tags";
import { isUrl, textBytes, textsFromTransfer, titleForText } from "../plan/text";
import { pathOfFile, STREAM_COPY_MIN_BYTES } from "../run/desktop";
import { findVaultDuplicates } from "../run/duplicates";
import { CodedError, errorMessage, executePlan, type ErrorCode, type UnitResult } from "../run/execute";
import { ensureFolder, namesInFolder, ObsidianPort, saveCapture } from "../run/obsidianPort";
import { formatNow, formatTime } from "../time";
import { choose } from "./confirm";
import type { Entry, NewEntry, PendingStore } from "./pending";
import { TagSuggest } from "./tagSuggest";

declare const __QD_DEV__: boolean;

export type CaptureWord = "word.photo" | "word.video" | "word.recording";

/** フォルダから取り込むファイルの上限（1回のドロップ） */
const MAX_FOLDER_FILES = 1000;
/** EXIF を探すために読む先頭の大きさ */
const EXIF_PROBE_BYTES = 128 * 1024;

function isFileDrag(e: DragEvent): boolean {
  return !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
}

/** クリップボードの画像に付く、意味のない名前（Chromium は image.png にする）。 */
function isGenericPastedName(name: string): boolean {
  return name === "" || /^image\.(png|jpe?g|gif|webp|bmp|tiff?)$/i.test(name);
}

function readAllEntries(dir: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = dir.createReader();
  const all: FileSystemEntry[] = [];
  return new Promise((resolve, reject) => {
    // readEntries は一度に全部を返すとは限らないので、空が返るまで繰り返す
    const next = () =>
      reader.readEntries((batch) => {
        if (batch.length === 0) resolve(all);
        else {
          all.push(...batch);
          next();
        }
      }, reject);
    next();
  });
}

async function filesInDirectory(dir: FileSystemDirectoryEntry, out: File[]): Promise<void> {
  for (const entry of await readAllEntries(dir)) {
    if (out.length >= MAX_FOLDER_FILES) return;
    // 隠しファイル（.DS_Store など）は除く
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory) {
      await filesInDirectory(entry as FileSystemDirectoryEntry, out);
    } else if (entry.isFile) {
      out.push(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)));
    }
  }
}

/** 変換の確定から、これより短い間に来たEnterは、確定のEnterとみなす（iPhone・iPad） */
const COMPOSITION_COMMIT_MS = 500;

export class DropPanel extends Component {
  el!: HTMLElement;
  private dragDepth = 0;
  /** 最後に入力欄へ写した下書きの版 */
  private seenDraftRev = -1;
  private dragCount = 0;
  private modal: CameraModal | RecorderModal | null = null;

  private zoneEl!: HTMLElement;
  private fileInput!: HTMLInputElement;
  private cameraInput!: HTMLInputElement;
  private listEl!: HTMLElement;
  private mergeBox!: HTMLInputElement;
  private titleWrap!: HTMLElement;
  private titleInput!: HTMLInputElement;
  private tagsInput!: HTMLInputElement;
  private memoInput!: HTMLTextAreaElement;
  private tagErrorEl!: HTMLElement;
  private progressEl!: HTMLElement;
  private liveEl!: HTMLElement;
  private clearBtn!: HTMLButtonElement;
  private createBtn!: HTMLButtonElement;

  constructor(
    private readonly plugin: QuickDropPlugin,
    private readonly host: HTMLElement,
    /** ノートを開くタブ。新規タブ、または専用タブ */
    private readonly leaf: WorkspaceLeaf | null,
    private readonly placement: "prepend" | "append",
  ) {
    super();
  }

  private get t() {
    return this.plugin.t;
  }

  private get store(): PendingStore {
    return this.plugin.pending;
  }

  /** 失敗の理由を利用者の言語にする。Obsidianやブラウザーが出した文言は、そのまま示す。 */
  private errorLabel(code: ErrorCode | undefined, path: string | undefined, fallback: string): string {
    return code ? this.t(`error.${code}`, { path: path ?? "" }) : fallback;
  }

  private describeError(e: unknown): string {
    return e instanceof CodedError ? this.errorLabel(e.code, e.path, e.message) : errorMessage(e);
  }

  onload(): void {
    const t = this.t;
    const draft = this.store.draft;
    this.el = this.host.createDiv({ cls: "quick-drop-panel" });
    if (this.placement === "prepend") {
      this.host.prepend(this.el);
      this.host.addClass("quick-drop-host");
    }
    if (Platform.isMobile) this.el.addClass("is-mobile");

    // 3.1 ドロップゾーン
    this.zoneEl = this.el.createDiv({ cls: "quick-drop-zone" });
    const add = this.zoneEl.createEl("button", { cls: "quick-drop-add clickable-icon", attr: { "aria-label": t("zone.add") } });
    setIcon(add, "plus");
    this.zoneEl.createDiv({ cls: "quick-drop-hint", text: t(Platform.isMobile ? "zone.hintMobile" : "zone.hint") });
    this.zoneEl.createDiv({ cls: "quick-drop-hint-more", text: t("zone.hintMore") });

    this.fileInput = this.el.createEl("input", { cls: "quick-drop-file-input", type: "file", attr: { multiple: "" } });
    this.cameraInput = this.el.createEl("input", {
      cls: "quick-drop-file-input",
      type: "file",
      attr: { accept: "image/*,video/*", capture: "environment" },
    });

    // 3.2 保留リスト
    this.listEl = this.el.createDiv({ cls: "quick-drop-pending" });

    const form = this.el.createDiv({ cls: "quick-drop-form" });
    const mergeLabel = form.createEl("label", { cls: "quick-drop-merge" });
    this.mergeBox = mergeLabel.createEl("input", { type: "checkbox" });
    this.mergeBox.checked = draft.merge;
    mergeLabel.createSpan({ text: t("merge.label") });

    const titleRow = form.createDiv({ cls: "quick-drop-field" });
    titleRow.createDiv({ cls: "quick-drop-label", text: t("title.label") });
    this.titleWrap = titleRow.createDiv({ cls: "quick-drop-title-wrap" });
    this.titleInput = this.titleWrap.createEl("input", {
      type: "text",
      attr: { placeholder: t("title.placeholder"), "aria-label": t("title.label") },
    });
    this.titleInput.value = draft.title;
    this.titleWrap.createDiv({ cls: "quick-drop-mask", text: t("title.mask") });

    const tagsRow = form.createDiv({ cls: "quick-drop-field" });
    tagsRow.createDiv({ cls: "quick-drop-label", text: t("tags.label") });
    this.tagsInput = tagsRow.createEl("input", {
      type: "text",
      attr: { placeholder: t("tags.placeholder"), "aria-label": t("tags.label") },
    });
    this.tagsInput.value = draft.tags;
    new TagSuggest(this.plugin.app, this.tagsInput, () => this.plugin.settings.recentTags);
    this.tagErrorEl = form.createDiv({ cls: "quick-drop-tag-error", attr: { role: "alert" } });

    const memoRow = form.createDiv({ cls: "quick-drop-field quick-drop-memo" });
    memoRow.createDiv({ cls: "quick-drop-label", text: t("memo.label") });
    this.memoInput = memoRow.createEl("textarea", {
      attr: { placeholder: t("memo.placeholder"), "aria-label": t("memo.label"), rows: 2 },
    });
    this.memoInput.value = draft.memo;

    const actions = form.createDiv({ cls: "quick-drop-actions" });
    // 設定への入口。部品の左下に置き、作成のボタン（右下）と離す
    const settingsBtn = actions.createEl("button", {
      cls: "clickable-icon quick-drop-settings",
      attr: { "aria-label": t("button.settings") },
    });
    setIcon(settingsBtn, "settings");
    this.progressEl = actions.createSpan({ cls: "quick-drop-progress", attr: { "aria-live": "polite" } });
    this.clearBtn = actions.createEl("button", { text: t("button.clear") });
    this.createBtn = actions.createEl("button", { cls: "mod-cta", text: t("button.create") });
    // 作成の結果などを読み上げる（画面には出さない）
    this.liveEl = this.el.createDiv({ cls: "quick-drop-live", attr: { "aria-live": "polite", role: "status" } });

    // イベント
    this.registerDomEvent(add, "click", (e) => this.openAddMenu(e));
    this.registerDomEvent(this.zoneEl, "dragenter", (e) => this.onDragEnter(e));
    this.registerDomEvent(this.zoneEl, "dragover", (e) => this.onDragOver(e));
    this.registerDomEvent(this.zoneEl, "dragleave", (e) => this.onDragLeave(e));
    this.registerDomEvent(this.zoneEl, "drop", (e) => this.onDrop(e));
    this.registerDomEvent(this.el.win, "dragend", () => {
      if (this.dragDepth > 0) this.endDrag();
    });
    this.registerDomEvent(this.el.win, "drop", () => {
      if (this.dragDepth > 0) this.endDrag();
    });
    this.registerDomEvent(this.el.win, "paste", (e) => this.onPaste(e));
    this.registerDomEvent(this.fileInput, "change", () => this.onFileInput(this.fileInput, false));
    this.registerDomEvent(this.cameraInput, "change", () => this.onFileInput(this.cameraInput, true));
    this.registerDomEvent(this.mergeBox, "change", () => this.onDraftInput());
    this.registerDomEvent(this.titleInput, "input", () => this.onDraftInput());
    this.registerDomEvent(this.tagsInput, "input", () => this.onDraftInput());
    this.registerDomEvent(this.memoInput, "input", () => this.onDraftInput());
    for (const input of [this.titleInput, this.tagsInput]) {
      let composedAt = -Infinity;
      this.registerDomEvent(input, "compositionend", (e) => {
        composedAt = e.timeStamp;
      });
      this.registerDomEvent(input, "keydown", (e) => {
        // 日本語などの変換を確定するEnterでは作らない。
        if (e.key !== "Enter" || e.isComposing) return;
        // WebKit（iPhone・iPad）では compositionend が先に届き、確定のEnterで isComposing が false になる。
        // そこで、確定の直後のEnterを1回だけ除く。ほかの環境では、確定のEnterは isComposing で分かる。
        // 2つの時刻は前後することがあるので、差の絶対値で見る。
        const commit = Platform.isIosApp && Math.abs(e.timeStamp - composedAt) < COMPOSITION_COMMIT_MS;
        composedAt = -Infinity;
        if (commit) return;
        e.preventDefault();
        this.createAll();
      });
    }
    this.registerDomEvent(this.createBtn, "click", () => this.createAll());
    this.registerDomEvent(this.clearBtn, "click", () => void this.clearAll());
    this.registerDomEvent(settingsBtn, "click", () => this.plugin.openSettings());

    this.register(this.store.subscribe(() => this.render()));
    this.render();
  }

  onunload(): void {
    const activeModal = this.modal;
    this.modal = null;
    if (activeModal instanceof RecorderModal) activeModal.forceClose();
    else activeModal?.close();
    this.el?.remove();
    if (this.placement === "prepend") this.host.removeClass("quick-drop-host");
  }

  /** 入力欄の内容を下書きに写す（他のタブの部品にも反映される）。 */
  private syncDraft(): void {
    const d = this.store.draft;
    d.title = this.titleInput.value;
    d.tags = this.tagsInput.value;
    d.memo = this.memoInput.value;
    d.merge = this.mergeBox.checked;
  }

  private onDraftInput(): void {
    this.syncDraft();
    this.store.draftChanged(this);
  }

  // ---- ドラッグ・ドロップ ----

  /** ブラウザーなど Obsidian の外から来た文字・リンクのドラッグか（タブやファイル一覧のドラッグは除く）。 */
  private isExternalTextDrag(e: DragEvent): boolean {
    const types = Array.from(e.dataTransfer?.types ?? []);
    if (!types.includes("text/uri-list") && !types.includes("text/html")) return false;
    const dm = (this.plugin.app as unknown as { dragManager?: { draggable?: unknown } }).dragManager;
    return !dm?.draggable;
  }

  private accepts(e: DragEvent): boolean {
    return isFileDrag(e) || this.isExternalTextDrag(e);
  }

  private onDragEnter(e: DragEvent) {
    if (!this.accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    this.dragDepth++;
    this.zoneEl.addClass("is-dragover");
    const items = e.dataTransfer?.items;
    this.dragCount = items ? Array.from(items).filter((i) => i.kind === "file").length : 0;
    if (typeof __QD_DEV__ !== "undefined" && __QD_DEV__) {
      this.plugin.devLog.drag = { types: Array.from(e.dataTransfer?.types ?? []), itemsDuringDrag: this.dragCount };
    }
    this.render();
  }

  private onDragOver(e: DragEvent) {
    if (!this.accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  }

  private onDragLeave(e: DragEvent) {
    if (!this.accepts(e)) return;
    e.stopPropagation();
    // 子要素をまたぐたびの点滅を避けるため、出入りの回数で判断する
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (this.dragDepth === 0) this.endDrag();
  }

  private endDrag() {
    this.dragDepth = 0;
    this.dragCount = 0;
    this.zoneEl.removeClass("is-dragover");
    this.render();
  }

  private onDrop(e: DragEvent) {
    if (!this.accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    this.endDrag();
    const dt = e.dataTransfer;
    if (!dt) return;
    // ハンドラーを抜けるとドロップのデータは読めなくなるため、最初の await より前に取り出す。
    // フォルダの FileSystemEntry は後からでも読める
    const files: File[] = [];
    const dirs: FileSystemDirectoryEntry[] = [];
    let unreadableFolders = 0;
    const items = Array.from(dt.items ?? []);
    if (items.length > 0) {
      for (const item of items) {
        if (item.kind !== "file") continue;
        const entry = item.webkitGetAsEntry?.();
        if (entry?.isDirectory) {
          if (typeof (entry as FileSystemDirectoryEntry).createReader === "function") dirs.push(entry as FileSystemDirectoryEntry);
          else unreadableFolders++;
          continue;
        }
        const f = item.getAsFile();
        if (f) files.push(f);
      }
      if (files.length === 0 && dirs.length === 0 && unreadableFolders === 0 && dt.files.length > 0) {
        files.push(...Array.from(dt.files));
      }
    } else {
      files.push(...Array.from(dt.files));
    }
    const texts =
      files.length === 0 && dirs.length === 0 && unreadableFolders === 0
        ? textsFromTransfer(safeGetData(dt, "text/uri-list"), safeGetData(dt, "text/plain"))
        : [];
    if (typeof __QD_DEV__ !== "undefined" && __QD_DEV__) {
      this.plugin.devLog.drop = { items: items.length, files: files.length, folders: dirs.length + unreadableFolders };
    }
    if (files.length > 0) this.receiveFiles(files);
    if (texts.length > 0) this.receiveTexts(texts);
    if (dirs.length > 0) {
      void this.receiveFolders(dirs, unreadableFolders);
    } else {
      if (unreadableFolders > 0) new Notice(this.t("notice.folders", { count: unreadableFolders }));
      if (files.length === 0 && texts.length === 0 && unreadableFolders === 0) new Notice(this.t("notice.noFiles"));
    }
  }

  private async receiveFolders(dirs: FileSystemDirectoryEntry[], alreadyFailed: number): Promise<void> {
    const files: File[] = [];
    let failed = alreadyFailed;
    for (const dir of dirs) {
      try {
        await filesInDirectory(dir, files);
      } catch (e) {
        failed++;
        console.error("Quick Drop: could not read a folder", e);
      }
    }
    if (failed > 0) new Notice(this.t("notice.folders", { count: failed }));
    if (files.length > 0) this.receiveFiles(files);
    else if (failed === 0) new Notice(this.t("notice.noFiles"));
  }

  // ---- 貼り付け ----

  /** この部品のタブで起きた貼り付けか。 */
  private isOwnPaste(e: ClipboardEvent): boolean {
    if (!this.el.isConnected) return false;
    // 別ウィンドウのノードでも判定できるよう、instanceof ではなく nodeType で確かめる
    const target = e.target as Node | null;
    if (!target || typeof target.nodeType !== "number") return false;
    if (this.el.contains(target)) return true;
    // タブ（リーフ）の中で起きたか。見出しなども含めるため、リーフの要素まで広げる
    const leafEl = this.host.closest(".workspace-leaf");
    if (leafEl?.contains(target) || this.host.contains(target)) return true;
    // 何も選ばれていない（body に向いた）貼り付けは、このタブが今のタブのときだけ受ける
    if (target === this.el.doc.body) {
      const ws = this.plugin.app.workspace as unknown as { getMostRecentLeaf?: () => unknown } | undefined;
      return !!this.leaf && ws?.getMostRecentLeaf?.() === this.leaf;
    }
    return false;
  }

  private onPaste(e: ClipboardEvent): void {
    if (!this.isOwnPaste(e)) return;
    const dt = e.clipboardData;
    if (!dt) return;
    const files = Array.from(dt.files ?? []);
    if (files.length > 0) {
      e.preventDefault();
      this.receiveFiles(files.map((f) => this.renamePasted(f)));
      return;
    }
    // 入力欄への文字の貼り付けは、そのまま入力欄に入れる
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
    const texts = textsFromTransfer(safeGetData(dt, "text/uri-list"), safeGetData(dt, "text/plain"));
    if (texts.length === 0) return;
    e.preventDefault();
    this.receiveTexts(texts);
  }

  private renamePasted(f: File): File {
    if (!isGenericPastedName(f.name)) return f;
    const ext = splitExtension(f.name).ext || extensionForMime(f.type, "png");
    return new File([f], `Pasted image ${formatNow("YYYYMMDDHHmmss")}.${ext}`, { type: f.type, lastModified: Date.now() });
  }

  /** コマンド・メニュー「クリップボードから追加」。 */
  async pasteFromClipboard(): Promise<void> {
    const clipboard = this.el.win.navigator.clipboard;
    const files: File[] = [];
    const texts: string[] = [];
    try {
      if (typeof clipboard?.read === "function") {
        for (const item of await clipboard.read()) {
          const imageType = item.types.find((type) => type.startsWith("image/"));
          if (imageType) {
            const blob = await item.getType(imageType);
            files.push(this.renamePasted(new File([blob], "", { type: imageType, lastModified: Date.now() })));
          } else if (item.types.includes("text/plain")) {
            const text = await (await item.getType("text/plain")).text();
            texts.push(...textsFromTransfer("", text));
          }
        }
      } else if (typeof clipboard?.readText === "function") {
        texts.push(...textsFromTransfer("", await clipboard.readText()));
      } else {
        throw new Error("Clipboard API is not available");
      }
    } catch (e) {
      new Notice(this.t("notice.clipboardFailed", { error: errorMessage(e) }));
      return;
    }
    if (files.length === 0 && texts.length === 0) {
      new Notice(this.t("notice.clipboardEmpty"));
      return;
    }
    if (files.length > 0) this.receiveFiles(files);
    if (texts.length > 0) this.receiveTexts(texts);
  }

  // ---- 追加 ----

  private openAddMenu(e: MouseEvent) {
    const t = this.t;
    const menu = new Menu();
    menu.addItem((i) => i.setTitle(t("menu.choose")).setIcon("folder-open").onClick(() => this.fileInput.click()));
    menu.addItem((i) => i.setTitle(t("menu.photo")).setIcon("camera").onClick(() => this.startPhoto()));
    menu.addItem((i) => i.setTitle(t("menu.record")).setIcon("mic").onClick(() => this.startRecording()));
    menu.addItem((i) => i.setTitle(t("menu.paste")).setIcon("clipboard-paste").onClick(() => void this.pasteFromClipboard()));
    menu.showAtMouseEvent(e);
  }

  private onFileInput(input: HTMLInputElement, fromCamera: boolean) {
    const files = Array.from(input.files ?? []);
    // 同じファイルを続けて選べるよう、値を空に戻す
    input.value = "";
    if (files.length === 0) return;
    if (fromCamera) {
      void this.saveCameraFiles(files);
    } else {
      this.receiveFiles(files);
    }
  }

  /** 4.4 撮影。モバイルは端末のカメラApp、デスクトップは内蔵の撮影画面（試験的）。 */
  startPhoto(): void {
    if (Platform.isMobile) {
      this.cameraInput.click();
      return;
    }
    if (this.modal) return;
    const modal = new CameraModal(
      this.plugin.app,
      this.plugin.i18n,
      async (blob) => this.saveCaptured(blob, "word.photo", "jpg"),
      () => this.fileInput.click(),
      () => {
        if (this.modal === modal) this.modal = null;
      },
    );
    this.modal = modal;
    modal.open();
  }

  /** 4.5 録音。 */
  startRecording(): void {
    if (this.modal) return;
    const modal = new RecorderModal(
      this.plugin.app,
      this.plugin.i18n,
      async (blob) => this.saveCaptured(blob, "word.recording", extensionForMime(blob.type, "webm")),
      () => {
        if (this.modal === modal) this.modal = null;
      },
    );
    this.modal = modal;
    modal.open();
    void modal.startRecording();
  }

  /** モバイルのカメラAppから返ったファイル。名前は端末任せで一定しないため、日時の名前に付け直す。 */
  private async saveCameraFiles(files: File[]) {
    for (const f of files) {
      const word: CaptureWord = f.type.startsWith("video/") ? "word.video" : "word.photo";
      const ext = splitExtension(f.name).ext || extensionForMime(f.type, "jpg");
      try {
        await this.saveCaptured(f, word, ext);
      } catch (e) {
        new Notice(this.t("notice.saveFailed", { error: this.describeError(e) }));
      }
    }
  }

  /** 撮影・録音したものを、その時点でVaultに保存して保留リストに入れる（4.5）。 */
  async saveCaptured(blob: Blob, word: CaptureWord, ext: string): Promise<void> {
    const stamp = formatNow("YYYY-MM-DD HHmmss");
    const { base, ext: e } = makeName(`${this.t(word)} ${stamp}`, ext, stamp);
    let file;
    try {
      file = await saveCapture(this.plugin.app, this.plugin.noteFolder(), joinName(base, e), await blob.arrayBuffer());
    } catch (err) {
      // 呼び出し側（撮影・録音の画面）が通知に出すので、ここで利用者の言語にしておく
      throw new Error(this.describeError(err));
    }
    this.addEntries([
      { name: file.name, size: file.stat.size, mime: blob.type, lastModified: file.stat.mtime, savedPath: file.path },
    ]);
  }

  private receiveFiles(files: File[]) {
    this.addEntries(files.map((f) => ({ name: f.name, size: f.size, mime: f.type, lastModified: f.lastModified, file: f })));
  }

  private receiveTexts(texts: string[]) {
    this.addEntries(
      texts.map((text) => ({
        name: titleForText(text) || this.t("pending.text"),
        size: textBytes(text),
        mime: isUrl(text) ? "text/uri-list" : "text/plain",
        lastModified: Date.now(),
        text,
      })),
    );
  }

  private entryKey(e: NewEntry): string | null {
    if (e.text !== undefined) return `text\u0000${e.text}`;
    if (e.file) return fingerprint(e.name, e.size, e.lastModified);
    return null;
  }

  private addEntries(incoming: NewEntry[]) {
    const store = this.store;
    const known = new Set(store.entries.map((e) => this.entryKey(e)).filter((k): k is string => k !== null));
    const added: Entry[] = [];
    let duplicates = 0;
    for (const n of incoming) {
      // 名前・サイズ・更新日時がすべて同じなら同じものとみなす（文字は中身で）
      const key = this.entryKey(n);
      if (key !== null) {
        if (known.has(key)) {
          duplicates++;
          continue;
        }
        known.add(key);
      }
      if (n.size === 0 && n.text === undefined) new Notice(this.t("notice.empty", { name: n.name }));
      added.push({ ...n, id: store.nextId() });
    }
    if (duplicates > 0) new Notice(this.t("notice.duplicates", { count: duplicates }));
    store.setEntries([...store.entries, ...added]);
    // 5.7 ドロップしたらすぐ作成
    if (added.length > 0 && this.plugin.settings.createOnDrop) {
      this.enqueue(
        added.map((e) => e.id),
        true,
      );
    }
  }

  private async removeEntry(entry: Entry) {
    const store = this.store;
    if (store.creating) return;
    const t = this.t;
    if (entry.savedPath) {
      const choice = await choose(this.plugin.app, t("confirm.removeCaptured", { name: entry.name }), [
        { label: t("confirm.cancel"), value: "cancel" as const },
        { label: t("confirm.keepFile"), value: "keep" as const },
        { label: t("confirm.deleteFile"), value: "delete" as const, warning: true },
      ]);
      if (choice === null || choice === "cancel") return;
      if (store.creating || !store.entries.includes(entry)) return;
      if (choice === "delete") await this.trashSaved([entry]);
    }
    store.setEntries(store.entries.filter((e) => e !== entry));
  }

  private async clearAll() {
    const t = this.t;
    const store = this.store;
    if (store.creating || store.entries.length === 0) return;
    const captured = store.entries.filter((e) => e.savedPath);
    if (captured.length > 0) {
      const choice = await choose(this.plugin.app, t("confirm.clearCaptured"), [
        { label: t("confirm.cancel"), value: "cancel" as const },
        { label: t("confirm.keepFile"), value: "keep" as const },
        { label: t("confirm.deleteFile"), value: "delete" as const, warning: true },
      ]);
      if (choice === null || choice === "cancel") return;
      if (store.creating) return;
      if (choice === "delete") {
        const remainingCaptured = store.entries.filter((e) => e.savedPath);
        await this.trashSaved(remainingCaptured);
        // 消したファイルの行は、この後に作成が始まっていても必ず外す
        store.setEntries(store.entries.filter((e) => !remainingCaptured.includes(e)));
      }
    }
    if (store.creating) {
      store.changed();
      return;
    }
    store.setEntries([]);
  }

  private async trashSaved(entries: Entry[]) {
    const { app } = this.plugin;
    for (const e of entries) {
      const file = e.savedPath ? app.vault.getFileByPath(e.savedPath) : null;
      if (!file) continue;
      try {
        await app.fileManager.trashFile(file);
      } catch (err) {
        new Notice(this.t("notice.leftovers", { paths: e.savedPath! }));
        console.error(err);
      }
    }
  }

  // ---- 作成 ----

  /**
   * 一覧のすべてからノートを作る（ボタン、Enter、コマンド「一覧からノートを作成」）。
   * 一覧が空なら、タイトルとメモだけでノートを1つ作る。
   */
  createAll(): void {
    const store = this.store;
    if (this.el.isConnected) this.syncDraft();
    if (!store.canCreate) return;
    this.enqueue(
      store.entries.map((e) => e.id),
      false,
    );
  }

  /** 作成は1回ずつ順に行う（連打や、作成中のすぐ作成、別のタブからの作成による重複を防ぐ）。 */
  private enqueue(ids: string[], instant: boolean) {
    void this.store.enqueue(() => this.create(ids, instant));
  }

  /** HEIC を変換する。変換できなかった件数を返す。 */
  private async convertHeic(targets: Entry[]): Promise<number> {
    let kept = 0;
    for (const e of targets) {
      if (!e.file || e.reusePath || !isHeic(e.name, e.mime)) continue;
      const converted = await convertHeicToJpeg(this.el.win, e.file).catch(() => null);
      if (!converted) {
        kept++;
        continue;
      }
      e.file = converted;
      e.name = converted.name;
      e.mime = converted.type;
      e.size = converted.size;
    }
    return kept;
  }

  /** Vault に同じ中身があれば、使い回すか尋ねる。false なら取りやめ。 */
  private async resolveDuplicates(targets: Entry[]): Promise<boolean> {
    const t = this.t;
    const candidates = targets
      .filter((e) => e.file && !e.reusePath && e.text === undefined && classify(e.name, e.mime) !== "markdown")
      .map((e) => ({ id: e.id, file: e.file! }));
    if (candidates.length === 0) return true;
    let dups: Map<string, string>;
    try {
      dups = await findVaultDuplicates(this.plugin.app, candidates);
    } catch (e) {
      console.error("Quick Drop: duplicate check failed", e);
      return true;
    }
    if (dups.size === 0) return true;
    const names = targets.filter((e) => dups.has(e.id)).map((e) => `${e.name} → ${dups.get(e.id)!}`);
    const choice = await choose(this.plugin.app, t("confirm.duplicates", { names: names.join(", ") }), [
      { label: t("confirm.cancel"), value: "cancel" as const },
      { label: t("confirm.copyAnyway"), value: "copy" as const },
      { label: t("confirm.useExisting"), value: "reuse" as const, cta: true },
    ]);
    if (choice === null || choice === "cancel") return false;
    if (choice === "reuse") for (const e of targets) if (dups.has(e.id)) e.reusePath = dups.get(e.id);
    return true;
  }

  private async loadTemplate(): Promise<string | null> {
    const configured = this.plugin.settings.noteTemplate.trim();
    if (configured === "") return null;
    const { vault } = this.plugin.app;
    const path = normalizePath(configured);
    const file = vault.getFileByPath(path) ?? vault.getFileByPath(`${path}.md`);
    if (!file) {
      new Notice(this.t("notice.templateMissing", { path: configured }));
      return null;
    }
    return vault.cachedRead(file);
  }

  /** 元のファイルの日時：写真の撮影日時、無ければ更新日時。単位に複数あれば最も古いもの。 */
  private async originalTime(unit: PlannedUnit): Promise<number> {
    const times: number[] = [];
    for (const id of unit.itemIds) {
      const e = this.store.entries.find((x) => x.id === id);
      if (!e || e.text !== undefined) continue;
      if (e.file && /\.jpe?g$/i.test(e.name)) {
        const head = await e.file.slice(0, EXIF_PROBE_BYTES).arrayBuffer().catch(() => null);
        const taken = head ? exifDateFromJpeg(head) : null;
        if (taken) {
          times.push(taken.getTime());
          continue;
        }
      }
      if (e.lastModified > 0) times.push(e.lastModified);
    }
    return times.length > 0 ? Math.min(...times) : Date.now();
  }

  /** ids が空なら、ファイルなしでタイトルとメモからノートを作る。 */
  private async create(ids: string[], instant: boolean): Promise<void> {
    const { app, settings } = this.plugin;
    const store = this.store;
    const t = this.t;
    const targets = store.entries.filter((e) => ids.includes(e.id));
    const draftOnly = ids.length === 0;
    if (!draftOnly && targets.length === 0) return;

    if (this.el.isConnected) this.syncDraft();
    const draft = { ...store.draft };
    // 連打の2回目は、1回目の作成で入力が空に戻っているのでここで止まる
    if (draftOnly && !hasNoteText(draft)) return;
    const parsed = parseTags(draft.tags);
    if (parsed.invalid.length > 0) {
      // 5.7：タグが無効なら作成せず、保留リストに残してタグ欄の誤りを示す
      new Notice(t("notice.invalidTags"));
      store.changed();
      return;
    }

    store.creating = true;
    store.changed();
    let results: UnitResult[] = [];
    try {
      if (settings.checkDuplicates && !(await this.resolveDuplicates(targets))) return;
      if (settings.convertHeic) {
        const kept = await this.convertHeic(targets);
        if (kept > 0) new Notice(t("notice.heicKept", { count: kept }));
      }

      const merge = draft.merge;
      const masked = isTitleMasked(targets.length, merge);
      const folder = this.plugin.noteFolder();
      const items: PlanItem[] = targets.map((e) => ({
        id: e.id,
        name: e.name,
        mime: e.mime,
        size: e.size,
        savedPath: e.reusePath ?? e.savedPath,
        text: e.text,
      }));
      const plan = buildPlan({
        items,
        merge,
        // マスク中のタイトルは使わない。すぐ作成では入力を渡し、使わなかったことを知らせる（5.7）
        title: masked && !instant ? "" : draft.title,
        memo: draft.memo,
        autoTitle: formatNow(settings.autoTitleFormat),
        existingNames: namesInFolder(app, folder),
      });

      const limitMb = Platform.isMobile ? settings.largeFileMbMobile : settings.largeFileMbDesktop;
      // デスクトップで直接コピーできる大きなファイルは、メモリに読み込まないので尋ねない
      const copiesDirectly = (item: PlanItem) => {
        const file = targets.find((e) => e.id === item.id)?.file;
        return !!file && file.size >= STREAM_COPY_MIN_BYTES && classify(item.name, item.mime) !== "markdown" && pathOfFile(file) !== null;
      };
      const large = largeItems(items, limitMb * 1024 * 1024).filter((i) => !copiesDirectly(i));
      if (large.length > 0 && !(await this.confirm(t("confirm.large", { limit: limitMb, names: large.map((i) => i.name).join(", ") })))) return;
      if (plan.units.length >= settings.bulkThreshold && !(await this.confirm(t("confirm.bulk", { count: plan.units.length })))) return;
      if (plan.titleIgnored) new Notice(t("notice.titleIgnored"));

      const template = await this.loadTemplate();
      for (const e of targets) e.error = undefined;
      store.changed();
      await ensureFolder(app, folder);
      const port = new ObsidianPort(app, (id) => store.entries.find((e) => e.id === id)?.file);
      const useOriginal = settings.writeCreated && settings.createdSource === "file";
      results = await executePlan(port, plan, {
        noteFolder: folder,
        tags: parsed.tags,
        created: settings.writeCreated ? formatNow(settings.createdFormat) : null,
        createdFor: useOriginal ? async (unit) => formatTime(await this.originalTime(unit), settings.createdFormat) : undefined,
        order: this.plugin.creationOrder,
        memo: draft.memo,
        template,
        formatDate: formatNow,
        sourceNames: (unit) =>
          unit.itemIds.map((id) => store.entries.find((e) => e.id === id)).flatMap((e) => (e && e.text === undefined ? [e.name] : [])),
        onProgress: (done, total) => this.setProgress(done, total),
      });
    } catch (e) {
      for (const entry of targets) entry.error = this.describeError(e);
      // ファイルなしでは理由を示す行が一覧に無いので、通知に出す
      if (draftOnly) this.announce(t("notice.createFailed", { error: this.describeError(e) }));
      else new Notice(t("notice.partial", { ok: 0, total: targets.length, failed: targets.length }));
    } finally {
      store.creating = false;
      this.setProgress(null, 0);
      store.changed();
    }
    if (results.length > 0) await this.finish(results, parsed.tags);
  }

  /** 通知に出し、読み上げにも渡す。 */
  private announce(message: string): void {
    new Notice(message);
    this.liveEl.setText(message);
  }

  private async finish(results: UnitResult[], usedTags: string[]) {
    const t = this.t;
    const { app, settings } = this.plugin;
    const store = this.store;
    const ok = results.filter((r) => r.ok);
    const failed = results.filter((r) => !r.ok);
    const done = new Set(ok.flatMap((r) => r.unit.itemIds));
    for (const r of failed) {
      for (const id of r.unit.itemIds) {
        const entry = store.entries.find((e) => e.id === id);
        if (entry) entry.error = this.errorLabel(r.errorCode, r.errorPath, r.error ?? "");
      }
    }
    store.setEntries(store.entries.filter((e) => !done.has(e.id)));

    if (ok.length > 0 && usedTags.length > 0) {
      settings.recentTags = pushRecentTags(settings.recentTags, usedTags);
      this.plugin.saveSettings().catch((e: unknown) => console.error("Quick Drop: could not save settings", e));
    }

    // タイトルやメモだけで作ったノート（作成単位は1つだけ）
    const draftOnly = results.every((r) => r.unit.itemIds.length === 0);
    let message: string;
    if (failed.length === 0) {
      message = t("notice.created", { count: ok.length });
      // 作成中にファイルが追加されても、使い終えた入力は残さない
      if (store.entries.length === 0 || draftOnly) {
        // 全部成功したらタイトル・タグ・メモを空にし、チェックボックスを初期状態に戻す（3.4）
        store.resetDraft(settings.mergeDefault);
      }
    } else if (draftOnly) {
      const r = failed[0]!;
      message = t("notice.createFailed", { error: this.errorLabel(r.errorCode, r.errorPath, r.error ?? "") });
    } else {
      message = t("notice.partial", { ok: ok.length, total: results.length, failed: failed.length });
    }
    this.announce(message);
    const leftovers = failed.flatMap((r) => r.leftovers);
    if (leftovers.length > 0) new Notice(t("notice.leftovers", { paths: leftovers.join(", ") }), 15000);
    store.changed();

    // 5.5 作成後に開く。開くとこのパネルは外れるので、最後に行う
    const notes = ok.map((r) => r.note).filter((n): n is NonNullable<typeof n> => !!n);
    const target =
      settings.openAfter === "first" ? notes[0] : settings.openAfter === "single" && notes.length === 1 ? notes[0] : undefined;
    const file = target ? app.vault.getFileByPath(target.path) : null;
    // 一覧に行が残っているとき（失敗など）は開かない。開くとこの部品が外れ、失敗の理由が見えなくなる
    if (file && this.leaf && this.el?.isConnected && store.entries.length === 0) {
      await this.leaf.openFile(file);
    }
  }

  private async confirm(message: string): Promise<boolean> {
    const t = this.t;
    const r = await choose(this.plugin.app, message, [
      { label: t("confirm.cancel"), value: false },
      { label: t("confirm.continue"), value: true, cta: true },
    ]);
    return r === true;
  }

  private setProgress(done: number | null, total: number) {
    this.progressEl.setText(done === null ? "" : this.t("progress", { done, total }));
  }

  /** 下書きを入力欄に写す（他のタブで変わったとき、作成後に空に戻したとき）。 */
  private applyDraft(): void {
    const store = this.store;
    if (store.draftRev === this.seenDraftRev) return;
    this.seenDraftRev = store.draftRev;
    if (store.draftOrigin === this) return;
    const d = store.draft;
    const set = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => {
      if (el.value !== v) el.value = v;
    };
    set(this.titleInput, d.title);
    set(this.tagsInput, d.tags);
    set(this.memoInput, d.memo);
    this.mergeBox.checked = d.merge;
  }

  private render() {
    if (!this.listEl) return;
    const t = this.t;
    const store = this.store;
    this.applyDraft();
    this.listEl.empty();
    this.listEl.toggleClass("is-empty", store.entries.length === 0);
    for (const entry of store.entries) {
      const row = this.listEl.createDiv({ cls: "quick-drop-item" });
      if (entry.error) row.addClass("is-error");
      const icon = entry.text !== undefined ? (isUrl(entry.text) ? "link" : "text") : iconForKind(classify(entry.name, entry.mime));
      setIcon(row.createSpan({ cls: "quick-drop-item-icon" }), icon);
      row.createSpan({ cls: "quick-drop-item-name", text: entry.name });
      row.createSpan({ cls: "quick-drop-item-size", text: formatSize(entry.size) });
      if (entry.savedPath) row.createSpan({ cls: "quick-drop-badge", text: t("pending.captured") });
      else if (entry.reusePath) row.createSpan({ cls: "quick-drop-badge", text: t("pending.existing") });
      else if (entry.text !== undefined) {
        row.createSpan({ cls: "quick-drop-badge", text: t(isUrl(entry.text) ? "pending.link" : "pending.text") });
      }
      const remove = row.createEl("button", { cls: "clickable-icon quick-drop-item-remove", attr: { "aria-label": t("pending.remove") } });
      setIcon(remove, "x");
      remove.disabled = store.creating;
      // 行は描き直すたびに作り直すため、要素に直接付ける（要素と一緒に消える）
      remove.addEventListener("click", () => void this.removeEntry(entry));
      if (entry.error) row.createDiv({ cls: "quick-drop-item-error", text: entry.error });
    }

    // 3.3 マスク。ドラッグ中に件数が取れれば予告する
    const dragging = this.dragDepth > 0 && this.dragCount > 0;
    const count = dragging ? (this.plugin.settings.createOnDrop ? 0 : store.entries.length) + this.dragCount : store.entries.length;
    const masked = isTitleMasked(count, this.mergeBox.checked);
    this.titleWrap.toggleClass("is-masked", masked);
    this.titleInput.disabled = masked;

    const parsed = parseTags(this.tagsInput.value);
    const invalid = parsed.invalid.length > 0;
    this.tagErrorEl.setText(invalid ? t("tags.invalid", { tags: parsed.invalid.join(" ") }) : "");
    this.tagsInput.toggleClass("is-invalid", invalid);

    this.createBtn.disabled = !store.canCreate || invalid;
    this.clearBtn.disabled = store.creating || store.entries.length === 0;
  }
}

/** getData は対応しない形式で例外を出す環境があるため、空文字に直す。 */
function safeGetData(dt: DataTransfer, type: string): string {
  try {
    return dt.getData(type) ?? "";
  } catch {
    return "";
  }
}
