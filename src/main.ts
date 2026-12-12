import { getLanguage, Notice, Plugin, TFile, type WorkspaceLeaf } from "obsidian";
import { Translator } from "./i18n";
import type { CreationOrder } from "./run/execute";
import { resolveNoteFolder } from "./run/obsidianPort";
import { DEFAULT_SETTINGS, QuickDropSettingTab, sanitizeSettings, type QuickDropSettings } from "./settings";
import { EMPTY_VIEW_TYPE, NewTabInjector } from "./ui/injector";
import type { DropPanel } from "./ui/panel";
import { PendingStore, sanitizeStoredCaptures, type StoredCapture } from "./ui/pending";
import { ICON, QuickDropView, VIEW_TYPE } from "./ui/view";

declare const __QD_DEV__: boolean;

export interface DevLog {
  drag?: { types: string[]; itemsDuringDrag: number };
  drop?: { items: number; files: number; folders: number };
}

interface InternalSetting {
  open(): void;
  openTabById?(id: string): unknown;
}

export default class QuickDropPlugin extends Plugin {
  settings: QuickDropSettings = { ...DEFAULT_SETTINGS };
  i18n!: Translator;
  t!: Translator["t"];
  injector!: NewTabInjector;
  /** 保留リストと下書き。タブではなくプラグインに持つ（部品が外れても失われない） */
  pending!: PendingStore;
  private storedCaptures: StoredCapture[] = [];
  /** 段階0の検証に使う記録（開発版のみ書き込む） */
  devLog: DevLog = {};
  /**
   * 5.6の作成順。ノートを先に空で作る順に確定する（0.2.0）。
   * 添付の保存先が「現在のファイルと同じフォルダ」「その下のサブフォルダ」や、ノートの場所・名前で
   * 保存先を変える他のプラグインの設定では、ノートが Vault に無いと getAvailablePathForAttachment() が
   * 正しい場所を返せない。ノートを先に作ればどの設定でも正しく、失敗したときは空のノートも
   * 取り消す（executePlan）ので、「添付を先に」の利点（空のノートが残らない）も失われない。
   */
  readonly creationOrder: CreationOrder = "note-first";
  private injectionNoticeShown = false;
  private unloaded = false;

  async onload(): Promise<void> {
    this.unloaded = false;
    this.i18n = new Translator(getLanguage());
    this.t = this.i18n.t;
    await this.loadSettings();
    this.pending = new PendingStore(this.settings.mergeDefault, () => {
      this.savePluginData().catch((e: unknown) => console.error("Quick Drop: could not save the pending list", e));
    });

    this.registerView(VIEW_TYPE, (leaf) => new QuickDropView(leaf, this));
    this.addSettingTab(new QuickDropSettingTab(this.app, this));

    this.injector = new NewTabInjector(this);
    this.app.workspace.onLayoutReady(() => {
      if (this.unloaded) return;
      // 前回の撮影・録音の項目を戻す（Vault から消えたものは除く）
      this.pending.restore(this.storedCaptures, (path) => this.app.vault.getFileByPath(path) !== null);
      this.registerEvent(
        this.app.vault.on("rename", (file, oldPath) => {
          if (file instanceof TFile) this.pending.onVaultRename(oldPath, file.path, file.name);
        }),
      );
      this.registerEvent(this.app.vault.on("delete", (file) => this.pending.onVaultDelete(file.path)));
      this.injector.sync();
      this.registerEvent(this.app.workspace.on("layout-change", () => this.injector.sync()));
      this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.injector.sync()));
    });

    this.addRibbonIcon(ICON, this.t("command.open"), () => void this.openQuickDrop());
    this.addCommand({ id: "open", name: this.t("command.open"), callback: () => void this.openQuickDrop() });
    this.addCommand({
      id: "take-photo",
      name: this.t("command.photo"),
      callback: async () => (await this.openQuickDrop())?.startPhoto(),
    });
    this.addCommand({
      id: "record-audio",
      name: this.t("command.record"),
      callback: async () => (await this.openQuickDrop())?.startRecording(),
    });

    this.addCommand({
      id: "create-notes",
      name: this.t("command.create"),
      checkCallback: (checking) => {
        if (this.pending.creating || this.pending.entries.length === 0) return false;
        if (!checking) void this.openQuickDrop().then((panel) => panel?.createAll());
        return true;
      },
    });
    this.addCommand({
      id: "paste-clipboard",
      name: this.t("command.paste"),
      callback: async () => (await this.openQuickDrop())?.pasteFromClipboard(),
    });

    if (typeof __QD_DEV__ !== "undefined" && __QD_DEV__) {
      const { registerDiagnostics } = await import("./dev/diagnostics");
      registerDiagnostics(this);
    }
  }

  onunload(): void {
    this.unloaded = true;
    this.injector?.removeAll();
  }

  async loadSettings(): Promise<void> {
    const raw: unknown = await this.loadData();
    this.settings = sanitizeSettings(raw);
    this.storedCaptures = sanitizeStoredCaptures((raw as { pendingCaptures?: unknown } | null)?.pendingCaptures);
  }

  /** 設定と、保留リストの撮影・録音の項目を data.json に書く。 */
  async savePluginData(): Promise<void> {
    const captures = this.pending ? this.pending.captures() : this.storedCaptures;
    await this.saveData({ ...this.settings, pendingCaptures: captures });
  }

  async saveSettings(): Promise<void> {
    await this.savePluginData();
    this.injector?.sync();
  }

  /**
   * 設定画面を Quick Drop の項で開く。app.setting は非公開のため、無ければ何もしない
   * （コマンドパレットや設定画面からは従来どおり開ける）。
   */
  openSettings(): void {
    const setting = (this.app as unknown as { setting?: InternalSetting }).setting;
    if (typeof setting?.open !== "function") return;
    setting.open();
    setting.openTabById?.(this.manifest.id);
  }

  noteFolder(): string {
    return resolveNoteFolder(this.app, this.settings.noteFolder);
  }

  notifyInjectionFailed(): void {
    if (this.injectionNoticeShown) return;
    this.injectionNoticeShown = true;
    new Notice(this.t("notice.injectFailed"));
  }

  /**
   * 6章：新規タブを開く。差し込みが使えない、または他のプラグインが新規タブを差し替えたときは、
   * 同じタブを専用のタブにする。
   */
  async openQuickDrop(): Promise<DropPanel | null> {
    const { workspace } = this.app;

    // 既にアクティブなタブが Quick Drop 表示中であれば無駄な新規タブを増やさない
    const current = workspace.getMostRecentLeaf();
    if (current) {
      if (current.view instanceof QuickDropView && current.view.panel) {
        await workspace.revealLeaf(current);
        return current.view.panel;
      }
      if (this.settings.showInNewTab && !this.injector.injectionFailed && current.view.getViewType() === EMPTY_VIEW_TYPE) {
        this.injector.sync();
        const existingPanel = this.injector.panelFor(current);
        if (existingPanel) {
          await workspace.revealLeaf(current);
          return existingPanel;
        }
      }
    }

    const leaf: WorkspaceLeaf = workspace.getLeaf("tab");
    if (this.settings.showInNewTab && !this.injector.injectionFailed) {
      workspace.setActiveLeaf(leaf, { focus: true });
      this.injector.sync();
      const panel = this.injector.panelFor(leaf);
      if (panel && leaf.view.getViewType() === EMPTY_VIEW_TYPE) return panel;
    }
    await leaf.setViewState({ type: VIEW_TYPE, active: true });
    await workspace.revealLeaf(leaf);
    return leaf.view instanceof QuickDropView ? leaf.view.panel : null;
  }
}