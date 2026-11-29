import { Modal, type App } from "obsidian";

export interface Choice<T> {
  label: string;
  value: T;
  cta?: boolean;
  warning?: boolean;
}

/** 選択肢を出して、選ばれた値を返す。閉じたら null。 */
export function choose<T>(app: App, message: string, choices: Choice<T>[]): Promise<T | null> {
  return new Promise((resolve) => {
    let settled = false;
    const modal = new (class extends Modal {
      onOpen() {
        this.contentEl.addClass("quick-drop-confirm");
        this.contentEl.createEl("p", { text: message });
        const row = this.contentEl.createDiv({ cls: "modal-button-container" });
        for (const c of choices) {
          const btn = row.createEl("button", { text: c.label });
          if (c.cta) btn.addClass("mod-cta");
          if (c.warning) btn.addClass("mod-warning");
          btn.addEventListener("click", () => {
            settled = true;
            resolve(c.value);
            this.close();
          });
        }
      }
      onClose() {
        this.contentEl.empty();
        if (!settled) resolve(null);
      }
    })(app);
    modal.open();
  });
}
