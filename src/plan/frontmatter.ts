// 5.4 フロントマターへの書き込み。processFrontMatter() のコールバックの中で使う純粋関数。

function cleanTagToken(s: string): string {
  return s.trim().replace(/^[#＃]/u, "");
}

/** 既存の tags の値（配列・文字列・その他）を文字列の配列に直す。 */
function existingTags(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      if (item === undefined || item === null) continue;
      if (typeof item === "string") {
        const cleaned = cleanTagToken(item);
        if (cleaned !== "") out.push(cleaned);
      } else {
        out.push(item);
      }
    }
    return out;
  }
  if (typeof value === "string") {
    return value
      .split(/[\s\u3000,、，]+/u)
      .map(cleanTagToken)
      .filter((s) => s !== "");
  }
  return [value];
}

function tagKey(value: unknown): string {
  return String(value).replace(/^[#＃]/u, "").normalize("NFC").toLowerCase();
}

/**
 * タグと作成日時をフロントマターに足す。
 * - 元からある値は消さない。tags は合流させ、大文字小文字だけの重複は既存のほうを残す。
 * - created は、元に無いときだけ足す（null なら書かない）。
 * - 足すタグがなく、元にも tags が無ければ tags を作らない。
 */
export function mergeFrontmatter(fm: Record<string, unknown>, tags: readonly string[], created: string | null): void {
  if (tags.length > 0) {
    const merged = existingTags(fm.tags);
    const seen = new Set(merged.map(tagKey));
    for (const tag of tags) {
      const key = tagKey(tag);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(tag);
    }
    fm.tags = merged;
  }
  if (created !== null && (fm.created === undefined || fm.created === null || fm.created === "")) {
    fm.created = created;
  }
}