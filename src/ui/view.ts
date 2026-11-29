// 専用のタブ。新規タブへの差し込みが使えないとき（オフ、失敗、他のプラグインが新規タブを差し替えた）に開く。

import { ItemView, type WorkspaceLeaf } from "obsidian";
import type QuickDropPlugin from "../main";
import { DropPanel } from "./panel";

export const VIEW_TYPE = "quick-drop";
export const ICON = "file-down";

export class QuickDropView extends ItemView {
  panel: DropPanel | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: QuickDropPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  getDisplayText(): string {
    return this.plugin.t("view.title");
  }

  getIcon(): string {
    return ICON;
  }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("quick-drop-view");
    this.panel = this.addChild(new DropPanel(this.plugin, this.contentEl, this.leaf, "append"));
  }

  async onClose(): Promise<void> {
    if (this.panel) this.removeChild(this.panel);
    this.panel = null;
  }
}
