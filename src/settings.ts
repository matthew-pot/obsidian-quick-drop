// 7章：設定項目と設定画面。

import {
  AbstractInputSuggest,
  PluginSettingTab,
  requireApiVersion,
  Setting,
  TFolder,
  type App,
  type SettingDefinitionItem,
  type TFile,
} from "obsidian";
import type QuickDropPlugin from "./main";

export type OpenAfter = "single" | "first" | "never";
/** created に書く日時：作成した時刻か、元のファイルの日時（写真なら撮影日時） */
export type CreatedSource = "now" | "file";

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
  /** ノートのテンプレート（Vault 内の .md のパス）。空なら使わない */
  noteTemplate: string;
  createdSource: CreatedSource;
  /** HEIC・HEIF を、端末が読めれば JPEG にして保存する */
  convertHeic: boolean;
  /** Vault に同じ中身のファイルがあるとき確かめる */
  checkDuplicates: boolean;
  /** 最近使ったタグ（タグ欄の補完。設定画面には出さない） */
  recentTags: string[];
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
  noteTemplate: "",
  createdSource: "now",
  convertHeic: true,
  checkDuplicates: true,
  recentTags: [],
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
    noteTemplate: typeof data.noteTemplate === "string" ? data.noteTemplate.trim() : DEFAULT_SETTINGS.noteTemplate,
    createdSource: data.createdSource === "file" || data.createdSource === "now" ? data.createdSource : DEFAULT_SETTINGS.createdSource,
    convertHeic: typeof data.convertHeic === "boolean" ? data.convertHeic : DEFAULT_SETTINGS.convertHeic,
    checkDuplicates: typeof data.checkDuplicates === "boolean" ? data.checkDuplicates : DEFAULT_SETTINGS.checkDuplicates,
    recentTags: Array.isArray(data.recentTags)
      ? (data.recentTags as unknown[]).filter((t): t is string => typeof t === "string" && t !== "").slice(0, 30)
      : [],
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

class TemplateSuggest extends AbstractInputSuggest<TFile> {
  constructor(
    app: App,
    private readonly inputEl: HTMLInputElement,
    private readonly onPick: (path: string) => void,
  ) {
    super(app, inputEl);
  }

  protected getSuggestions(query: string): TFile[] {
    const q = query.toLowerCase();
    return this.app.vault
      .getMarkdownFiles()
      .filter((f) => f.path.toLowerCase().includes(q))
      .slice(0, 50);
  }

  renderSuggestion(file: TFile, el: HTMLElement): void {
    el.setText(file.path);
  }

  selectSuggestion(file: TFile): void {
    this.inputEl.value = file.path;
    this.onPick(file.path);
    this.close();
  }
}

interface SettingRow {
  name: string;
  desc: string;
  /** 表示するかどうか。無ければ常に表示する */
  visible?: () => boolean;
  build: (setting: Setting) => void;
}

export class QuickDropSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: QuickDropPlugin,
  ) {
    super(app, plugin);
  }

  /** Obsidian 1.13.0 以降：宣言型で描画され、設定の検索の対象になる。 */
  override getSettingDefinitions(): SettingDefinitionItem[] {
    return this.rows().map((row) => ({
      name: row.name,
      desc: row.desc,
      visible: row.visible,
      render: (setting: Setting) => QuickDropSettingTab.applyRow(setting, row),
    }));
  }

  /** Obsidian 1.13.0 より前（getSettingDefinitions() が呼ばれない版）の描画。行の定義は共通。 */
  override display(): void {
    const { containerEl } = this;
    containerEl.empty();
    for (const row of this.rows()) {
      if (row.visible && !row.visible()) continue;
      QuickDropSettingTab.applyRow(new Setting(containerEl), row);
    }
  }

  private static applyRow(setting: Setting, row: SettingRow): void {
    setting.setName(row.name).setDesc(row.desc);
    row.build(setting);
  }

  /** 他の行の表示・非表示が変わったときに呼ぶ。 */
  private refreshVisibility(): void {
    if (requireApiVersion("1.13.0")) this.refreshDomState();
    else this.display();
  }

  private rows(): SettingRow[] {
    const { t } = this.plugin;
    const s = this.plugin.settings;
    // 変更の通知（onChange など）は戻り値を待たないので、Promise を返さず、ここで保存の失敗を拾う。
    // after は保存が終わってから呼ぶ。
    const save = (after?: () => void): void => {
      this.plugin.saveSettings().then(after, (e: unknown) => console.error("Quick Drop: could not save settings", e));
    };

    const toggle = (get: () => boolean, set: (v: boolean) => void, after?: () => void) => (setting: Setting) => {
      setting.addToggle((c) =>
        c.setValue(get()).onChange((v) => {
          set(v);
          save(after);
        }),
      );
    };

    const numberRow = (name: string, desc: string, get: () => number, set: (n: number) => void): SettingRow => ({
      name,
      desc,
      build: (setting) => {
        setting.addText((c) => {
          c.inputEl.type = "number";
          c.inputEl.min = "1";
          c.setValue(String(get())).onChange((v) => {
            const n = Number(v);
            if (Number.isFinite(n) && n >= 1) {
              set(Math.floor(n));
              save();
            }
          });
        });
      },
    });

    return [
      {
        name: t("settings.showInNewTab"),
        desc: t("settings.showInNewTabDesc"),
        build: toggle(() => s.showInNewTab, (v) => (s.showInNewTab = v)),
      },
      {
        name: t("settings.createOnDrop"),
        desc: t("settings.createOnDropDesc"),
        build: toggle(() => s.createOnDrop, (v) => (s.createOnDrop = v)),
      },
      {
        name: t("settings.mergeDefault"),
        desc: t("settings.mergeDefaultDesc"),
        build: toggle(() => s.mergeDefault, (v) => (s.mergeDefault = v)),
      },
      {
        name: t("settings.noteFolder"),
        desc: t("settings.noteFolderDesc"),
        build: (setting) => {
          setting.addText((c) => {
            c.setPlaceholder(t("settings.noteFolderPlaceholder"))
              .setValue(s.noteFolder)
              .onChange((v) => {
                s.noteFolder = v.trim();
                save();
              });
            new FolderSuggest(this.app, c.inputEl, (path) => {
              s.noteFolder = path;
              save();
            });
          });
        },
      },
      {
        name: t("settings.template"),
        desc: t("settings.templateDesc"),
        build: (setting) => {
          setting.addText((c) => {
            c.setPlaceholder(t("settings.templatePlaceholder"))
              .setValue(s.noteTemplate)
              .onChange((v) => {
                s.noteTemplate = v.trim();
                save();
              });
            new TemplateSuggest(this.app, c.inputEl, (path) => {
              s.noteTemplate = path;
              save();
            });
          });
        },
      },
      {
        name: t("settings.autoTitle"),
        desc: t("settings.autoTitleDesc"),
        build: (setting) => {
          setting.addMomentFormat((c) =>
            c
              .setDefaultFormat(DEFAULT_SETTINGS.autoTitleFormat)
              .setValue(s.autoTitleFormat)
              .onChange((v) => {
                s.autoTitleFormat = v.trim() || DEFAULT_SETTINGS.autoTitleFormat;
                save();
              }),
          );
        },
      },
      {
        name: t("settings.created"),
        desc: t("settings.createdDesc"),
        build: toggle(
          () => s.writeCreated,
          (v) => (s.writeCreated = v),
          () => this.refreshVisibility(),
        ),
      },
      {
        name: t("settings.createdFormat"),
        desc: t("settings.createdFormatDesc"),
        visible: () => s.writeCreated,
        build: (setting) => {
          setting.addMomentFormat((c) =>
            c
              .setDefaultFormat(DEFAULT_SETTINGS.createdFormat)
              .setValue(s.createdFormat)
              .onChange((v) => {
                s.createdFormat = v.trim() || DEFAULT_SETTINGS.createdFormat;
                save();
              }),
          );
        },
      },
      {
        name: t("settings.createdSource"),
        desc: t("settings.createdSourceDesc"),
        visible: () => s.writeCreated,
        build: (setting) => {
          setting.addDropdown((c) =>
            c
              .addOption("now", t("settings.createdSourceNow"))
              .addOption("file", t("settings.createdSourceFile"))
              .setValue(s.createdSource)
              .onChange((v) => {
                s.createdSource = v === "file" ? "file" : "now";
                save();
              }),
          );
        },
      },
      {
        name: t("settings.convertHeic"),
        desc: t("settings.convertHeicDesc"),
        build: toggle(() => s.convertHeic, (v) => (s.convertHeic = v)),
      },
      {
        name: t("settings.checkDuplicates"),
        desc: t("settings.checkDuplicatesDesc"),
        build: toggle(() => s.checkDuplicates, (v) => (s.checkDuplicates = v)),
      },
      {
        name: t("settings.openAfter"),
        desc: t("settings.openAfterDesc"),
        build: (setting) => {
          setting.addDropdown((c) =>
            c
              .addOption("single", t("settings.openSingle"))
              .addOption("first", t("settings.openFirst"))
              .addOption("never", t("settings.openNever"))
              .setValue(s.openAfter)
              .onChange((v) => {
                s.openAfter = v as OpenAfter;
                save();
              }),
          );
        },
      },
      numberRow(t("settings.largeDesktop"), t("settings.largeDesc"), () => s.largeFileMbDesktop, (n) => (s.largeFileMbDesktop = n)),
      numberRow(t("settings.largeMobile"), t("settings.largeDesc"), () => s.largeFileMbMobile, (n) => (s.largeFileMbMobile = n)),
      numberRow(t("settings.bulk"), t("settings.bulkDesc"), () => s.bulkThreshold, (n) => (s.bulkThreshold = n)),
    ];
  }
}
