// 4.2 受け取るファイルの種類。Obsidianに依存しない純粋関数。

export type FileKind = "image" | "audio" | "video" | "pdf" | "markdown" | "other";

// 埋め込むのは、Obsidianの公式ヘルプ（対応ファイル形式）に挙がっている拡張子だけ（2026-11-29に再確認）。
// heic・heif・aac・opus・m4v は一覧に無いため、リンクにする。
const IMAGE = new Set(["avif", "bmp", "gif", "jpeg", "jpg", "png", "svg", "webp"]);
const AUDIO = new Set(["3gp", "flac", "m4a", "mp3", "ogg", "wav"]);
const VIDEO = new Set(["mkv", "mov", "mp4", "ogv"]);

/**
 * ファイル名を拡張子（点なし、元の大文字小文字のまま）とそれ以外に分ける。
 * 拡張子がなければ ext は空文字。先頭の点（".env" など）は拡張子とみなさない。
 */
export function splitExtension(fileName: string): { base: string; ext: string } {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0 || dot === fileName.length - 1) return { base: fileName, ext: "" };
  return { base: fileName.slice(0, dot), ext: fileName.slice(dot + 1) };
}

/**
 * 種類を判定する。webm は音声と動画の両方にあるため MIME タイプで見分け、
 * 不明なら動画とする。
 */
export function classify(fileName: string, mimeType = ""): FileKind {
  const ext = splitExtension(fileName).ext.toLowerCase();
  if (ext === "webm") return mimeType.toLowerCase().startsWith("audio/") ? "audio" : "video";
  if (IMAGE.has(ext)) return "image";
  if (AUDIO.has(ext)) return "audio";
  if (VIDEO.has(ext)) return "video";
  if (ext === "pdf") return "pdf";
  if (ext === "md") return "markdown";
  return "other";
}

/** ノートに埋め込む（![[ ]]）か。それ以外はリンクにする。 */
export function isEmbeddable(kind: FileKind): boolean {
  return kind === "image" || kind === "audio" || kind === "video" || kind === "pdf";
}