// ノートの本文の組み立て（メモ欄とテンプレート）。純粋関数。

export interface TemplateVars {
  /** ノートの名前（拡張子なし） */
  title: string;
  /** 埋め込み・リンク・文字を並べたもの */
  content: string;
  memo: string;
  tags: readonly string[];
  /** 元のファイル名 */
  sources: readonly string[];
  /** moment の書式で今の日時を書式化する */
  formatDate: (format: string) => string;
}

const CONTENT = /\{\{\s*(content|attachments)\s*\}\}/i;

const MEMO = /\{\{\s*memo(?::[^}]*)?\s*\}\}/i;

/** テンプレートに {{memo}} があるか。 */
export function templateUsesMemo(template: string): boolean {
  return MEMO.test(template);
}

/**
 * テンプレートの差し込み。使えるもの：
 * {{title}} {{content}}（別名 {{attachments}}） {{memo}} {{tags}} {{source}} {{date}} {{time}} {{date:書式}}
 * {{content}} が無いテンプレートでは、中身を最後に足す（ファイルが消えないように）。
 * 知らない {{…}} はそのまま残す（Templater などの記法と混ぜられるように）。
 */
export function renderTemplate(template: string, vars: TemplateVars): string {
  const hasContent = CONTENT.test(template);
  let out = template.replace(/\{\{\s*([a-z]+)(?::([^}]*))?\s*\}\}/gi, (m, rawName: string, arg: string | undefined) => {
    const name = rawName.toLowerCase();
    switch (name) {
      case "title":
        return vars.title;
      case "content":
      case "attachments":
        return vars.content;
      case "memo":
        return vars.memo;
      case "tags":
        return vars.tags.map((t) => `#${t}`).join(" ");
      case "source":
        return vars.sources.join(", ");
      case "date":
        return vars.formatDate(arg?.trim() || "YYYY-MM-DD");
      case "time":
        return vars.formatDate(arg?.trim() || "HH:mm");
      default:
        return m;
    }
  });
  if (!hasContent && vars.content !== "") {
    out = out.replace(/\s*$/, "") + "\n\n" + vars.content;
  }
  return out.endsWith("\n") ? out : out + "\n";
}

/** テンプレートを使わないときの本文：メモ、空行、中身。 */
export function composeBody(memo: string, content: string): string {
  const parts = [memo.trim(), content].filter((s) => s !== "");
  return parts.length > 0 ? parts.join("\n\n") + "\n" : "";
}

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/** フロントマターがあればその後に、無ければ先頭に block を入れる。 */
export function insertAfterFrontmatter(text: string, block: string): string {
  const b = block.trim();
  if (b === "") return text;
  const m = FRONTMATTER.exec(text);
  if (!m) return text === "" ? b + "\n" : `${b}\n\n${text}`;
  const head = m[0].endsWith("\n") ? m[0] : m[0] + "\n";
  const rest = text.slice(m[0].length);
  return `${head}${b}\n${rest === "" ? "" : "\n" + rest.replace(/^\r?\n/, "")}`;
}
