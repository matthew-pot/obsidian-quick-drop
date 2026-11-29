// 表示用の小さな関数。純粋関数。

import type { FileKind } from "./kinds";

/** 3.2：保留リストのサイズ表示（例：2.1MB）。 */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)}GB`;
}

/** 保留リストの種類のアイコン（Obsidianに同梱のLucideの名前）。 */
export function iconForKind(kind: FileKind): string {
  switch (kind) {
    case "image":
      return "image";
    case "audio":
      return "music";
    case "video":
      return "video";
    case "pdf":
    case "markdown":
      return "file-text";
    default:
      return "file";
  }
}
