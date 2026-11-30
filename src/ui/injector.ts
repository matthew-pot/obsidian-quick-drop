// 10.2 新規タブへの差し込み。頼る非公開の事実は、新規タブのビュー種別名 "empty" だけ。

import type { View, WorkspaceLeaf } from "obsidian";
import type QuickDropPlugin from "../main";
import { DropPanel } from "./panel";

export const EMPTY_VIEW_TYPE = "empty";

function isHtmlElement(el: unknown): el is HTMLElement {
  if (!el || typeof el !== "object") return false;
  if (el instanceof HTMLElement) return true;
  // 別ウィンドウに切り出したタブの要素は、そのウィンドウの HTMLElement で判定する
  const ctor = (el as { win?: { HTMLElement?: typeof HTMLElement } }).win?.HTMLElement;
  return typeof ctor === "function" && el instanceof ctor;
}

export class NewTabInjector {
  /** 差し込み済みのビューと部品。ビューが変われば（タブの内容が変われば）作り直す */
  private readonly panels = new Map<View, DropPanel>();
  private failed = false;

  constructor(private readonly plugin: QuickDropPlugin) {}

  get injectionFailed(): boolean {
    return this.failed;
  }

  get count(): number {
    return this.panels.size;
  }

  /** layout-change と active-leaf-change のたびに呼ぶ。何度呼ばれても1つしか入らない。 */
  sync(): void {
    // タブが別の内容に変わったものを破棄する
    for (const [view, panel] of this.panels) {
      if (view.leaf.view !== view || !panel.el.isConnected || !this.plugin.settings.showInNewTab) {
        this.remove(view);
      }
    }
    if (!this.plugin.settings.showInNewTab || this.failed) return;

    for (const leaf of this.plugin.app.workspace.getLeavesOfType(EMPTY_VIEW_TYPE)) {
      const view = leaf.view;
      if (this.panels.has(view)) continue;
      const contentEl = (view as unknown as { contentEl?: unknown }).contentEl;
      if (!isHtmlElement(contentEl)) {
        // 9章：差し込みを止め、専用タブで使えるようにする。一度だけ通知する
        this.failed = true;
        this.plugin.notifyInjectionFailed();
        return;
      }
      const panel = new DropPanel(this.plugin, contentEl, leaf, "prepend");
      this.plugin.addChild(panel);
      this.panels.set(view, panel);
    }
  }

  panelFor(leaf: WorkspaceLeaf): DropPanel | undefined {
    return this.panels.get(leaf.view);
  }

  private remove(view: View) {
    const panel = this.panels.get(view);
    this.panels.delete(view);
    if (panel) this.plugin.removeChild(panel);
  }

  removeAll(): void {
    for (const view of [...this.panels.keys()]) this.remove(view);
  }
}