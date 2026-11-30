// 5.2 名前の決め方。ノートのタイトルにも添付のファイル名にも使う。純粋関数。

/** 拡張子を含めた名前の上限（UTF-8のバイト数、暫定）。OSの上限255バイトに連番の余地を残す。 */
export const MAX_NAME_BYTES = 200;
const MAX_EXT_BYTES = 32;

/** 最後の手段の名前。自動タイトルの書式自体が空になった場合だけに使う。 */
const LAST_RESORT = "Untitled";

// 制御文字は \p{Cc}（U+0000〜U+001F、U+007F〜U+009F）で指定する
const FORBIDDEN = /[\\/:*?"<>|#^[\]\p{Cc}]/gu;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

const encoder = new TextEncoder();
export function utf8Bytes(s: string): number {
  return encoder.encode(s).length;
}

/** 手順3：前後の空白、先頭の「.」、末尾の「.」と空白を、変化がなくなるまで取り除く。 */
function trimEdges(s: string): string {
  let prev: string;
  do {
    prev = s;
    s = s.trim().replace(/^\.+/, "").replace(/[.\s]+$/, "");
  } while (s !== prev);
  return s;
}

/** 手順1〜3。空になりうる。 */
function clean(raw: string): string {
  return trimEdges(raw.normalize("NFC").replace(FORBIDDEN, "-"));
}

/**
 * 手順1〜5：拡張子を除いた名前を整える。
 * @param fallback 空になったときに使う名前（自動タイトル）。これも同じ規則で整える。
 */
export function sanitizeBase(raw: string, fallback: string): string {
  let base = clean(raw);
  if (base === "") base = clean(fallback);
  if (base === "") base = LAST_RESORT;
  if (RESERVED.test(base)) base += "-";
  return base;
}

function graphemes(s: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Seg) return Array.from(new Seg(undefined, { granularity: "grapheme" }).segment(s), (x) => x.segment);
  return Array.from(s);
}

/** 拡張子を整える（禁止文字を除き、空白を除く）。 */
export function sanitizeExtension(ext: string): string {
  const cleaned = ext.normalize("NFC").replace(FORBIDDEN, "").replace(/[\s.]/g, "");
  if (utf8Bytes(cleaned) <= MAX_EXT_BYTES) return cleaned;
  let out = "";
  let used = 0;
  for (const g of graphemes(cleaned)) {
    const b = utf8Bytes(g);
    if (used + b > MAX_EXT_BYTES) break;
    out += g;
    used += b;
  }
  return out;
}

/**
 * 手順6：拡張子を含めて maxBytes に収まるよう、名前の末尾を文字（書記素）単位で削る。
 * 削った結果の末尾の「.」と空白も取り除く。収まらなければ空文字を返す。
 */
export function fitBytes(base: string, ext: string, maxBytes = MAX_NAME_BYTES): string {
  const extBytes = ext ? utf8Bytes("." + ext) : 0;
  const budget = maxBytes - extBytes;
  if (budget <= 0) return "";
  let out = base;
  if (utf8Bytes(base) > budget) {
    out = "";
    let used = 0;
    for (const g of graphemes(base)) {
      const b = utf8Bytes(g);
      if (used + b > budget) break;
      out += g;
      used += b;
    }
    out = trimEdges(out);
  }
  if (out !== "" && RESERVED.test(out)) {
    out = utf8Bytes(out + "-") <= budget ? out + "-" : "";
  }
  return out;
}

export function joinName(base: string, ext: string): string {
  return ext ? `${base}.${ext}` : base;
}

/**
 * 手順1〜6をまとめて適用し、ファイル名の部品を返す（連番はまだ付けない）。
 */
export function makeName(
  rawBase: string,
  rawExt: string,
  fallback: string,
  maxBytes = MAX_NAME_BYTES,
): { base: string; ext: string } {
  let ext = sanitizeExtension(rawExt);
  if (ext && utf8Bytes("." + ext) + utf8Bytes(LAST_RESORT) > maxBytes) {
    ext = "";
  }
  let base = fitBytes(sanitizeBase(rawBase, fallback), ext, maxBytes);
  if (base === "") base = fitBytes(sanitizeBase("", fallback), ext, maxBytes) || LAST_RESORT;
  return { base, ext };
}

/** 大文字小文字を区別しない比較のための鍵。 */
export function nameKey(fullName: string): string {
  return fullName.normalize("NFC").toLowerCase();
}

/**
 * 手順7：同じフォルダに同名があれば、末尾に「 1」「 2」…と空いている最小の番号を付ける。
 * 比較は大文字小文字を区別しない。`taken` には nameKey() 済みの名前を入れておく。
 * 決めた名前は `taken` に加える（同じ回にこれから作る名前も使用済みとして数えるため）。
 */
export function claimUnique(base: string, ext: string, taken: Set<string>): string {
  let candidate = base;
  for (let n = 1; taken.has(nameKey(joinName(candidate, ext))); n++) {
    candidate = `${base} ${n}`;
  }
  taken.add(nameKey(joinName(candidate, ext)));
  return candidate;
}