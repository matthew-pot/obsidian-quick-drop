// 7章：設定項目と設定画面。

import { AbstractInputSuggest, PluginSettingTab, Setting, TFolder, type App } from "obsidian";
import type QuickDropPlugin from "./main";

export type OpenAfter = "single" | "first" | "never";

export interface QuickDropSettings {
  showInNewTab: boolean;
  createOnDrop: boolean;
  mergeDefault: boolean;
  /** 空なら Obsidian の「新規ノートの作成場所」に従う */
  noteFolder: string;
  autoTitleFormat: string;
  writeCreated: boolean;
  createdFormat: string;
  openAfter: OpenAfter;
  largeFileMbDesktop: number;
  largeFileMbMobile: number;
  bulkThreshold: number;
}

/** 数値と書式の既定値は暫定（7章）。 */
export const DEFAULT_SETTINGS: QuickDropSettings = {
  showInNewTab: true,
  createOnDrop: false,
  mergeDefault: false,
  noteFolder: "",
  autoTitleFormat: "YYYY-MM-DD HHmm",
  writeCreated: true,
  createdFormat: "YYYY-MM-DDTHH:mm",
  openAfter: "single",
  largeFileMbDesktop: 100,
  largeFileMbMobile: 50,
  bulkThreshold: 20,
};

function positiveInt(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

export function sanitizeSettings(raw: unknown): QuickDropSettings {
  const data = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<QuickDropSettings>;
  const openAfter: OpenAfter =
    data.openAfter === "single" || data.openAfter === "first" || data.openAfter === "never"
      ? data.openAfter
      : DEFAULT_SETTINGS.openAfter;

  return {
    showInNewTab: typeof data.showInNewTab === "boolean" ? data.showInNewTab : DEFAULT_SETTINGS.showInNewTab,
    createOnDrop: typeof data.createOnDrop === "boolean" ? data.createOnDrop : DEFAULT_SETTINGS.createOnDrop,
    mergeDefault: typeof data.mergeDefault === "boolean" ? data.mergeDefault : DEFAULT_SETTINGS.mergeDefault,
    noteFolder: typeof data.noteFolder === "string" ? data.noteFolder.trim() : DEFAULT_SETTINGS.noteFolder,
    autoTitleFormat:
      typeof data.autoTitleFormat === "string" && data.autoTitleFormat.trim() !== ""
        ? data.autoTitleFormat.trim()
        : DEFAULT_SETTINGS.autoTitleFormat,
    writeCreated: typeof data.writeCreated === "boolean" ? data.writeCreated : DEFAULT_SETTINGS.writeCreated,
    createdFormat:
      typeof data.createdFormat === "string" && data.createdFormat.trim() !== ""
        ? data.createdFormat.trim()
        : DEFAULT_SETTINGS.createdFormat,
    openAfter,
    largeFileMbDesktop: positiveInt(data.largeFileMbDesktop, DEFAULT_SETTINGS.largeFileMbDesktop),
    largeFileMbMobile: positiveInt(data.largeFileMbMobile, DEFAULT_SETTINGS.largeFileMbMobile),
    bulkThreshold: positiveInt(data.bulkThreshold, DEFAULT_SETTINGS.bulkThreshold),
  };
}

class FolderSuggest extends AbstractInputSuggest<TFolder> {
  constructor(
    app: App,
    private readonly inputEl: HTMLInputElement,
    private readonly onPick: (path: string) => void,
  ) {
    super(app, inputEl);
  }

  protected getSuggestions(query: string): TFolder[] {
    const q = query.toLowerCase();
    return this.app.vault
      .getAllFolders(false)
      .filter((f) => f.path.toLowerCase().includes(q))
      .slice(0, 50);
  }

  renderSuggestion(folder: TFolder, el: HTMLElement): void {
    el.setText(folder.path);
  }

  selectSuggestion(folder: TFolder): void {
    this.inputEl.value = folder.path;
    this.onPick(folder.path);
    this.close();
  }
}

export class QuickDropSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: QuickDropPlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    const { t } = this.plugin;
    const s = this.plugin.settings;
    const save = async () => this.plugin.saveSettings();
    containerEl.empty();

    new Setting(containerEl)
      .setName(t("settings.showInNewTab"))
      .setDesc(t("settings.showInNewTabDesc"))
      .addToggle((c) =>
        c.setValue(s.showInNewTab).onChange(async (v) => {
          s.showInNewTab = v;
          await save();
        }),
      );

    new Setting(containerEl)
      .setName(t("settings.createOnDrop"))
      .setDesc(t("settings.createOnDropDesc"))
      .addToggle((c) =>
        c.setValue(s.createOnDrop).onChange(async (v) => {
          s.createOnDrop = v;
          await save();
        }),
      );

    new Setting(containerEl)
      .setName(t("settings.mergeDefault"))
      .setDesc(t("settings.mergeDefaultDesc"))
      .addToggle((c) =>
        c.setValue(s.mergeDefault).onChange(async (v) => {
          s.mergeDefault = v;
          await save();
        }),
      );

    new Setting(containerEl)
      .setName(t("settings.noteFolder"))
      .setDesc(t("settings.noteFolderDesc"))
      .addText((c) => {
        c.setPlaceholder(t("settings.noteFolderPlaceholder"))
          .setValue(s.noteFolder)
          .onChange(async (v) => {
            s.noteFolder = v.trim();
            await save();
          });
        new FolderSuggest(this.app, c.inputEl, async (path) => {
          s.noteFolder = path;
          await save();
        });
      });

    new Setting(containerEl)
      .setName(t("settings.autoTitle"))
      .setDesc(t("settings.autoTitleDesc"))
      .addMomentFormat((c) =>
        c
          .setDefaultFormat(DEFAULT_SETTINGS.autoTitleFormat)
          .setValue(s.autoTitleFormat)
          .onChange(async (v) => {
            s.autoTitleFormat = v.trim() || DEFAULT_SETTINGS.autoTitleFormat;
            await save();
          }),
      );

    new Setting(containerEl)
      .setName(t("settings.created"))
      .setDesc(t("settings.createdDesc"))
      .addToggle((c) =>
        c.setValue(s.writeCreated).onChange(async (v) => {
          s.writeCreated = v;
          await save();
          this.display();
        }),
      );

    if (s.writeCreated) {
      new Setting(containerEl)
        .setName(t("settings.createdFormat"))
        .setDesc(t("settings.createdFormatDesc"))
        .addMomentFormat((c) =>
          c
            .setDefaultFormat(DEFAULT_SETTINGS.createdFormat)
            .setValue(s.createdFormat)
            .onChange(async (v) => {
              s.createdFormat = v.trim() || DEFAULT_SETTINGS.createdFormat;
              await save();
            }),
        );
    }

    new Setting(containerEl)
      .setName(t("settings.openAfter"))
      .setDesc(t("settings.openAfterDesc"))
      .addDropdown((c) =>
        c
          .addOption("single", t("settings.openSingle"))
          .addOption("first", t("settings.openFirst"))
          .addOption("never", t("settings.openNever"))
          .setValue(s.openAfter)
          .onChange(async (v) => {
            s.openAfter = v as OpenAfter;
            await save();
          }),
      );

    const numberSetting = (name: string, desc: string, get: () => number, set: (n: number) => void) =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addText((c) => {
          c.inputEl.type = "number";
          c.inputEl.min = "1";
          c.setValue(String(get())).onChange(async (v) => {
            const n = Number(v);
            if (Number.isFinite(n) && n >= 1) {
              set(Math.floor(n));
              await save();
            }
          });
        });

    numberSetting(t("settings.largeDesktop"), t("settings.largeDesc"), () => s.largeFileMbDesktop, (n) => (s.largeFileMbDesktop = n));
    numberSetting(t("settings.largeMobile"), t("settings.largeDesc"), () => s.largeFileMbMobile, (n) => (s.largeFileMbMobile = n));
    numberSetting(t("settings.bulk"), t("settings.bulkDesc"), () => s.bulkThreshold, (n) => (s.bulkThreshold = n));
  }
}