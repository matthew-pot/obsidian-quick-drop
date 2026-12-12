// 取り込む Markdown の中の、相対パスで参照しているファイル（画像など）を見つけて書き換える。純粋関数。

export interface LocalRef {
  start: number;
  end: number;
  /** 先頭に「!」が付いた埋め込みか */
  embed: boolean;
  /** 元のファイルからの相対パス（URLデコード済み） */
  target: string;
  /** Markdown リンクの表示文字、ウィキリンクの別名 */
  alias?: string;
}

const MD_LINK = /(!?)\[([^\]\n]*)\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g;
const WIKI_LINK = /(!?)\[\[([^\]|#^\n]+)(?:[#^][^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g;
const FENCE = /^(```|~~~)/;

function hasExtension(path: string): boolean {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1;
}

/** 取り込み対象にするか：URL、絶対パス、ページ内の見出し、Markdown（他のノート）、拡張子の無いものは除く。 */
export function isLocalAsset(target: string): boolean {
  const t = target.trim();
  if (t === "" || t.startsWith("#") || t.startsWith("/") || t.startsWith("\\")) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return false;
  if (/\.md$/i.test(t)) return false;
  return hasExtension(t);
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** コードブロックの範囲（その中のリンクは書き換えない）。 */
function codeRanges(md: string): [number, number][] {
  const ranges: [number, number][] = [];
  let pos = 0;
  let open: { start: number; fence: string } | null = null;
  for (const line of md.split("\n")) {
    const trimmed = line.trimStart();
    const m = FENCE.exec(trimmed);
    if (m) {
      if (!open) open = { start: pos, fence: m[1]! };
      else if (trimmed.startsWith(open.fence)) {
        ranges.push([open.start, pos + line.length]);
        open = null;
      }
    }
    pos += line.length + 1;
  }
  if (open) ranges.push([open.start, md.length]);
  // インラインコード
  for (const m of md.matchAll(/`[^`\n]+`/g)) ranges.push([m.index, m.index + m[0].length]);
  return ranges;
}

export function findLocalRefs(md: string): LocalRef[] {
  const code = codeRanges(md);
  const inCode = (i: number) => code.some(([s, e]) => i >= s && i < e);
  const refs: LocalRef[] = [];
  for (const m of md.matchAll(MD_LINK)) {
    if (inCode(m.index)) continue;
    let raw = m[3]!;
    if (raw.startsWith("<") && raw.endsWith(">")) raw = raw.slice(1, -1);
    const target = decode(raw);
    if (!isLocalAsset(target)) continue;
    refs.push({ start: m.index, end: m.index + m[0].length, embed: m[1] === "!", target, alias: m[2] || undefined });
  }
  for (const m of md.matchAll(WIKI_LINK)) {
    if (inCode(m.index)) continue;
    const target = m[2]!.trim();
    if (!isLocalAsset(target)) continue;
    refs.push({ start: m.index, end: m.index + m[0].length, embed: m[1] === "!", target, alias: m[3] || undefined });
  }
  return refs.sort((a, b) => a.start - b.start);
}

/** replacement が null を返した参照はそのまま残す。 */
export function replaceRefs(md: string, refs: readonly LocalRef[], replacement: (ref: LocalRef) => string | null): string {
  let out = "";
  let last = 0;
  for (const ref of [...refs].sort((a, b) => a.start - b.start)) {
    if (ref.start < last) continue;
    const r = replacement(ref);
    if (r === null) continue;
    out += md.slice(last, ref.start) + r;
    last = ref.end;
  }
  return out + md.slice(last);
}
