// 3章の画面：ドロップゾーン、保留リスト、入力欄。新規タブにも専用タブにも同じ部品を載せる（10.1）。

import { Component, Menu, Notice, Platform, setIcon, type WorkspaceLeaf } from "obsidian";
import { CameraModal } from "../capture/camera";
import { extensionForMime } from "../capture/media";
import { RecorderModal } from "../capture/recorder";
import type QuickDropPlugin from "../main";
import { formatSize, iconForKind } from "../plan/format";
import { classify, splitExtension } from "../plan/kinds";
import { joinName, makeName } from "../plan/names";
import { buildPlan, fingerprint, isTitleMasked, largeItems, type PlanItem } from "../plan/plan";
import { parseTags } from "../plan/tags";
import { CodedError, errorMessage, executePlan, type ErrorCode, type UnitResult } from "../run/execute";
import { ensureFolder, namesInFolder, ObsidianPort, saveCapture } from "../run/obsidianPort";
import { formatNow } from "../time";
import { choose } from "./confirm";

declare const __QD_DEV__: boolean;

interface Entry {
  id: string;
  name: string;
  size: number;
  mime: string;
  lastModified: number;
  /** 外部のファイル（読むだけで、移動も削除もしない） */
  file?: File;
  /** 撮影・録音でVaultに保存済みのとき、そのパス */
  savedPath?: string;
  error?: string;
}

type NewEntry = Omit<Entry, "id">;

export type CaptureWord = "word.photo" | "word.video" | "word.recording";

function isFileDrag(e: DragEvent): boolean {
  return !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
}

export class DropPanel extends Component {
  el!: HTMLElement;
  private entries: Entry[] = [];
  private seq = 0;
  private creating = false;
  private queue: Promise<void> = Promise.resolve();
  private dragDepth = 0;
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
  private tagErrorEl!: HTMLElement;
  private progressEl!: HTMLElement;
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

  /** 失敗の理由を利用者の言語にする。Obsidianやブラウザーが出した文言は、そのまま示す。 */
  private errorLabel(code: ErrorCode | undefined, path: string | undefined, fallback: string): string {
    return code ? this.t(`error.${code}`, { path: path ?? "" }) : fallback;
  }

  private describeError(e: unknown): string {
    return e instanceof CodedError ? this.errorLabel(e.code, e.path, e.message) : errorMessage(e);
  }

  onload(): void {
    const t = this.t;
    const s = this.plugin.settings;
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
    this.mergeBox.checked = s.mergeDefault;
    mergeLabel.createSpan({ text: t("merge.label") });

    const titleRow = form.createDiv({ cls: "quick-drop-field" });
    titleRow.createDiv({ cls: "quick-drop-label", text: t("title.label") });
    this.titleWrap = titleRow.createDiv({ cls: "quick-drop-title-wrap" });
    this.titleInput = this.titleWrap.createEl("input", {
      type: "text",
      attr: { placeholder: t("title.placeholder"), "aria-label": t("title.label") },
    });
    this.titleWrap.createDiv({ cls: "quick-drop-mask", text: t("title.mask") });

    const tagsRow = form.createDiv({ cls: "quick-drop-field" });
    tagsRow.createDiv({ cls: "quick-drop-label", text: t("tags.label") });
    this.tagsInput = tagsRow.createEl("input", {
      type: "text",
      attr: { placeholder: t("tags.placeholder"), "aria-label": t("tags.label") },
    });
    this.tagErrorEl = form.createDiv({ cls: "quick-drop-tag-error" });

    const actions = form.createDiv({ cls: "quick-drop-actions" });
    // 設定への入口。部品の左下に置き、作成のボタン（右下）と離す
    const settingsBtn = actions.createEl("button", {
      cls: "clickable-icon quick-drop-settings",
      attr: { "aria-label": t("button.settings") },
    });
    setIcon(settingsBtn, "settings");
    this.progressEl = actions.createSpan({ cls: "quick-drop-progress" });
    this.clearBtn = actions.createEl("button", { text: t("button.clear") });
    this.createBtn = actions.createEl("button", { cls: "mod-cta", text: t("button.create") });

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
    this.registerDomEvent(this.fileInput, "change", () => this.onFileInput(this.fileInput, false));
    this.registerDomEvent(this.cameraInput, "change", () => this.onFileInput(this.cameraInput, true));
    this.registerDomEvent(this.mergeBox, "change", () => this.render());
    this.registerDomEvent(this.tagsInput, "input", () => this.render());
    for (const input of [this.titleInput, this.tagsInput]) {
      this.registerDomEvent(input, "keydown", (e) => {
        // 日本語などの変換を確定するEnterでは作らない（6章）
        if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        this.onCreateClick();
      });
    }
    this.registerDomEvent(this.createBtn, "click", () => this.onCreateClick());
    this.registerDomEvent(this.clearBtn, "click", () => void this.clearAll());
    this.registerDomEvent(settingsBtn, "click", () => this.plugin.openSettings());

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

  private onDragEnter(e: DragEvent) {
    if (!isFileDrag(e)) return;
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
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  }

  private onDragLeave(e: DragEvent) {
    if (!isFileDrag(e)) return;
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
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    this.endDrag();
    const dt = e.dataTransfer;
    if (!dt) return;
    // ハンドラーを抜けるとドロップのデータは読めなくなるため、最初の await より前に取り出す
    const files: File[] = [];
    let folders = 0;
    const items = Array.from(dt.items ?? []);
    if (items.length > 0) {
      for (const item of items) {
        if (item.kind !== "file") continue;
        const entry = item.webkitGetAsEntry?.();
        if (entry?.isDirectory) {
          folders++;
          continue;
        }
        const f = item.getAsFile();
        if (f) files.push(f);
      }
      if (files.length === 0 && folders === 0 && dt.files.length > 0) {
        files.push(...Array.from(dt.files));
      }
    } else {
      files.push(...Array.from(dt.files));
    }
    if (typeof __QD_DEV__ !== "undefined" && __QD_DEV__) {
      this.plugin.devLog.drop = { items: items.length, files: files.length, folders };
    }
    if (folders > 0) new Notice(this.t("notice.folders", { count: folders }));
    if (files.length === 0) {
      if (folders === 0) new Notice(this.t("notice.noFiles"));
      return;
    }
    this.receiveFiles(files);
  }

  private openAddMenu(e: MouseEvent) {
    const t = this.t;
    const menu = new Menu();
    menu.addItem((i) => i.setTitle(t("menu.choose")).setIcon("folder-open").onClick(() => this.fileInput.click()));
    menu.addItem((i) => i.setTitle(t("menu.photo")).setIcon("camera").onClick(() => this.startPhoto()));
    menu.addItem((i) => i.setTitle(t("menu.record")).setIcon("mic").onClick(() => this.startRecording()));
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

  private addEntries(incoming: NewEntry[]) {
    const known = new Set(this.entries.filter((e) => e.file).map((e) => fingerprint(e.name, e.size, e.lastModified)));
    const added: Entry[] = [];
    let duplicates = 0;
    for (const n of incoming) {
      if (n.file) {
        // 名前・サイズ・更新日時がすべて同じなら同じものとみなす
        const fp = fingerprint(n.name, n.size, n.lastModified);
        if (known.has(fp)) {
          duplicates++;
          continue;
        }
        known.add(fp);
      }
      if (n.size === 0) new Notice(this.t("notice.empty", { name: n.name }));
      const entry: Entry = { ...n, id: String(++this.seq) };
      this.entries.push(entry);
      added.push(entry);
    }
    if (duplicates > 0) new Notice(this.t("notice.duplicates", { count: duplicates }));
    this.render();
    // 5.7 ドロップしたらすぐ作成
    if (added.length > 0 && this.plugin.settings.createOnDrop) {
      this.enqueue(
        added.map((e) => e.id),
        true,
      );
    }
  }

  private async removeEntry(entry: Entry) {
    if (this.creating) return;
    const t = this.t;
    if (entry.savedPath) {
      const choice = await choose(this.plugin.app, t("confirm.removeCaptured", { name: entry.name }), [
        { label: t("confirm.cancel"), value: "cancel" as const },
        { label: t("confirm.keepFile"), value: "keep" as const },
        { label: t("confirm.deleteFile"), value: "delete" as const, warning: true },
      ]);
      if (choice === null || choice === "cancel") return;
      if (this.creating || !this.entries.includes(entry)) return;
      if (choice === "delete") await this.trashSaved([entry]);
    }
    this.entries = this.entries.filter((e) => e !== entry);
    this.render();
  }

  private async clearAll() {
    const t = this.t;
    if (this.creating || this.entries.length === 0) return;
    const captured = this.entries.filter((e) => e.savedPath);
    if (captured.length > 0) {
      const choice = await choose(this.plugin.app, t("confirm.clearCaptured"), [
        { label: t("confirm.cancel"), value: "cancel" as const },
        { label: t("confirm.keepFile"), value: "keep" as const },
        { label: t("confirm.deleteFile"), value: "delete" as const, warning: true },
      ]);
      if (choice === null || choice === "cancel") return;
      if (this.creating) return;
      if (choice === "delete") {
        const remainingCaptured = this.entries.filter((e) => e.savedPath);
        await this.trashSaved(remainingCaptured);
        // 消したファイルの行は、この後に作成が始まっていても必ず外す
        this.entries = this.entries.filter((e) => !remainingCaptured.includes(e));
      }
    }
    if (this.creating) {
      this.render();
      return;
    }
    this.entries = [];
    this.render();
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

  private onCreateClick() {
    if (this.creating || this.entries.length === 0) return;
    this.enqueue(
      this.entries.map((e) => e.id),
      false,
    );
  }

  /** 作成は1回ずつ順に行う（連打や、作成中のすぐ作成による重複を防ぐ）。 */
  private enqueue(ids: string[], instant: boolean) {
    this.queue = this.queue.then(() => this.create(ids, instant)).catch((e) => console.error("Quick Drop", e));
  }

  private async create(ids: string[], instant: boolean): Promise<void> {
    const { app, settings } = this.plugin;
    const t = this.t;
    const targets = this.entries.filter((e) => ids.includes(e.id));
    if (targets.length === 0) return;

    const parsed = parseTags(this.tagsInput.value);
    if (parsed.invalid.length > 0) {
      // 5.7：タグが無効なら作成せず、保留リストに残してタグ欄の誤りを示す
      new Notice(t("notice.invalidTags"));
      this.render();
      return;
    }

    this.creating = true;
    this.render();
    let results: UnitResult[] = [];
    try {
      const merge = this.mergeBox.checked;
      const masked = isTitleMasked(targets.length, merge);
      const folder = this.plugin.noteFolder();
      const items: PlanItem[] = targets.map((e) => ({ id: e.id, name: e.name, mime: e.mime, size: e.size, savedPath: e.savedPath }));
      const plan = buildPlan({
        items,
        merge,
        // マスク中のタイトルは使わない。すぐ作成では入力を渡し、使わなかったことを知らせる（5.7）
        title: masked && !instant ? "" : this.titleInput.value,
        autoTitle: formatNow(settings.autoTitleFormat),
        existingNames: namesInFolder(app, folder),
      });

      const limitMb = Platform.isMobile ? settings.largeFileMbMobile : settings.largeFileMbDesktop;
      const large = largeItems(items, limitMb * 1024 * 1024);
      if (large.length > 0 && !(await this.confirm(t("confirm.large", { limit: limitMb, names: large.map((i) => i.name).join(", ") })))) return;
      if (plan.units.length >= settings.bulkThreshold && !(await this.confirm(t("confirm.bulk", { count: plan.units.length })))) return;
      if (plan.titleIgnored) new Notice(t("notice.titleIgnored"));

      for (const e of targets) e.error = undefined;
      this.render();
      await ensureFolder(app, folder);
      const port = new ObsidianPort(app, (id) => this.entries.find((e) => e.id === id)?.file);
      results = await executePlan(port, plan, {
        noteFolder: folder,
        tags: parsed.tags,
        created: settings.writeCreated ? formatNow(settings.createdFormat) : null,
        order: this.plugin.creationOrder,
        onProgress: (done, total) => this.setProgress(done, total),
      });
    } catch (e) {
      for (const entry of targets) entry.error = this.describeError(e);
      new Notice(t("notice.partial", { ok: 0, total: targets.length, failed: targets.length }));
    } finally {
      this.creating = false;
      this.setProgress(null, 0);
      this.render();
    }
    if (results.length > 0) await this.finish(results);
    this.render();
  }

  private async finish(results: UnitResult[]) {
    const t = this.t;
    const { app, settings } = this.plugin;
    const ok = results.filter((r) => r.ok);
    const failed = results.filter((r) => !r.ok);
    const done = new Set(ok.flatMap((r) => r.unit.itemIds));
    for (const r of failed) {
      for (const id of r.unit.itemIds) {
        const entry = this.entries.find((e) => e.id === id);
        if (entry) entry.error = this.errorLabel(r.errorCode, r.errorPath, r.error ?? "");
      }
    }
    this.entries = this.entries.filter((e) => !done.has(e.id));

    if (failed.length === 0) {
      new Notice(t("notice.created", { count: ok.length }));
      if (this.entries.length === 0) {
        // 全部成功したらタイトルとタグを空にし、チェックボックスを初期状態に戻す（3.4）
        this.titleInput.value = "";
        this.tagsInput.value = "";
        this.mergeBox.checked = settings.mergeDefault;
      }
    } else {
      new Notice(t("notice.partial", { ok: ok.length, total: results.length, failed: failed.length }));
    }
    const leftovers = failed.flatMap((r) => r.leftovers);
    if (leftovers.length > 0) new Notice(t("notice.leftovers", { paths: leftovers.join(", ") }), 15000);
    this.render();

    // 5.5 作成後に開く。開くとこのパネルは外れるので、最後に行う
    const notes = ok.map((r) => r.note).filter((n): n is NonNullable<typeof n> => !!n);
    const target =
      settings.openAfter === "first" ? notes[0] : settings.openAfter === "single" && notes.length === 1 ? notes[0] : undefined;
    const file = target ? app.vault.getFileByPath(target.path) : null;
    // 一覧に行が残っているとき（失敗など）は開かない。開くとこの部品が外れ、失敗の理由が見えなくなる
    if (file && this.leaf && this.el?.isConnected && this.entries.length === 0) {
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

  private render() {
    if (!this.listEl) return;
    const t = this.t;
    this.listEl.empty();
    this.listEl.toggleClass("is-empty", this.entries.length === 0);
    for (const entry of this.entries) {
      const row = this.listEl.createDiv({ cls: "quick-drop-item" });
      if (entry.error) row.addClass("is-error");
      setIcon(row.createSpan({ cls: "quick-drop-item-icon" }), iconForKind(classify(entry.name, entry.mime)));
      row.createSpan({ cls: "quick-drop-item-name", text: entry.name });
      row.createSpan({ cls: "quick-drop-item-size", text: formatSize(entry.size) });
      if (entry.savedPath) row.createSpan({ cls: "quick-drop-badge", text: t("pending.captured") });
      const remove = row.createEl("button", { cls: "clickable-icon quick-drop-item-remove", attr: { "aria-label": t("pending.remove") } });
      setIcon(remove, "x");
      remove.disabled = this.creating;
      // 行は描き直すたびに作り直すため、要素に直接付ける（要素と一緒に消える）
      remove.addEventListener("click", () => void this.removeEntry(entry));
      if (entry.error) row.createDiv({ cls: "quick-drop-item-error", text: entry.error });
    }

    // 3.3 マスク。ドラッグ中に件数が取れれば予告する
    const dragging = this.dragDepth > 0 && this.dragCount > 0;
    const count = dragging ? (this.plugin.settings.createOnDrop ? 0 : this.entries.length) + this.dragCount : this.entries.length;
    const masked = isTitleMasked(count, this.mergeBox.checked);
    this.titleWrap.toggleClass("is-masked", masked);
    this.titleInput.disabled = masked;

    const parsed = parseTags(this.tagsInput.value);
    const invalid = parsed.invalid.length > 0;
    this.tagErrorEl.setText(invalid ? t("tags.invalid", { tags: parsed.invalid.join(" ") }) : "");
    this.tagsInput.toggleClass("is-invalid", invalid);

    this.createBtn.disabled = this.creating || this.entries.length === 0 || invalid;
    this.clearBtn.disabled = this.creating || this.entries.length === 0;
  }
}