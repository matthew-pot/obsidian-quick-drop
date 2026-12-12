// 5.3 タグの解釈。純粋関数。

export interface TagParseResult {
  /** 有効なタグ（先頭の # なし、入力順、大文字小文字だけの重複は先のものを残す） */
  tags: string[];
  /** 無効なタグ（入力されたままの形） */
  invalid: string[];
}

// \u3000 は全角の空白（\s にも含まれるが、区切りとして明示する）
const SEPARATORS = /[\s\u3000,、，]+/u;
const ALLOWED = /^[\p{L}\p{M}\p{N}_\-/]+$/u;
const NON_DIGIT = /[^\p{Nd}/]/u;

/**
 * Obsidianの公式ヘルプの条件：文字、数字、_、-、/ からなり、数字以外を1文字以上含み、
 * 空白を含まない。加えて、/ で区切った各部分が空でないこと。
 */
export function isValidTag(tag: string): boolean {
  if (!ALLOWED.test(tag)) return false;
  if (!NON_DIGIT.test(tag)) return false;
  return tag.split("/").every((part) => part.length > 0);
}

export function parseTags(input: string): TagParseResult {
  const tags: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const token of input.normalize("NFC").split(SEPARATORS)) {
    if (token === "") continue;
    const tag = token.replace(/^[#＃]/u, "");
    if (tag === "") continue; // 「#」だけの入力は無視する
    if (!isValidTag(tag)) {
      invalid.push(token);
      continue;
    }
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return { tags, invalid };
}

const TOKEN_SEPARATOR = /[\s\u3000,、，]/u;

/** タグ欄で、カーソルの直前にある入力中のタグ（# を除く）と、その開始位置。 */
export function currentTagToken(value: string, caret: number): { token: string; start: number } {
  let start = caret;
  while (start > 0 && !TOKEN_SEPARATOR.test(value[start - 1]!)) start--;
  const raw = value.slice(start, caret);
  return { token: raw.replace(/^[#＃]/u, ""), start };
}

/** 入力中のタグを候補で置き換え、後ろに空白を1つ置く。新しい値とカーソル位置を返す。 */
export function replaceTagToken(value: string, caret: number, tag: string): { value: string; caret: number } {
  const { start } = currentTagToken(value, caret);
  let end = caret;
  while (end < value.length && !TOKEN_SEPARATOR.test(value[end]!)) end++;
  const inserted = `#${tag} `;
  const rest = value.slice(end).replace(/^[\s\u3000]+/u, "");
  return { value: value.slice(0, start) + inserted + rest, caret: start + inserted.length };
}

/** 最近使ったタグの一覧を更新する（新しいものを先頭に、大文字小文字の違いは1つにまとめる）。 */
export function pushRecentTags(recent: readonly string[], used: readonly string[], max = 30): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of [...used, ...recent]) {
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out.slice(0, max);
}
