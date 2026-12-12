// ドロップ・貼り付けされた文字やURLの扱い。純粋関数。

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\/\S+$/i;

export function isUrl(s: string): boolean {
  return SCHEME.test(s.trim());
}

/**
 * ドロップ・貼り付けのデータから、保留リストに入れる文字の一覧を取り出す。
 * text/uri-list は1行に1つのURL（# で始まる行は注釈）。URLがあればそれを1件ずつ、
 * 無ければ text/plain を1件にする。空なら空の配列。
 */
export function textsFromTransfer(uriList: string, plain: string): string[] {
  const urls = uriList
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#") && isUrl(l));
  if (urls.length > 0) return [...new Set(urls)];
  const text = plain.replace(/\r\n/g, "\n").trim();
  return text === "" ? [] : [text];
}

/** 文字の項目からノートのタイトルの元を作る。URLなら「ホスト名 パスの最後」、文なら最初の行。 */
export function titleForText(text: string, maxChars = 60): string {
  const t = text.trim();
  if (isUrl(t)) {
    try {
      const u = new URL(t);
      const last = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "");
      return [u.hostname.replace(/^www\./, ""), last].filter(Boolean).join(" ");
    } catch {
      return t.slice(0, maxChars);
    }
  }
  const first = t.split("\n")[0] ?? "";
  const chars = Array.from(first);
  return chars.length > maxChars ? chars.slice(0, maxChars).join("") : first;
}

/** ノートの本文に入れる形。URLは1行に置けばObsidianがリンクにする。 */
export function bodyForText(text: string): string {
  return text.trim();
}

/** UTF-8 のバイト数（保留リストのサイズ表示用）。 */
export function textBytes(text: string): number {
  return new TextEncoder().encode(text).length;
}
