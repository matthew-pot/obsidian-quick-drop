// デスクトップ版（Electron）だけで使える処理。モバイルでは何もせず null を返す。
// - ドロップしたファイルの元の場所を得る（webUtils.getPathForFile、古い Electron では File.path）
// - 取り込む Markdown の隣にある画像などを読む
// - 大きなファイルを、メモリに読み込まずに Vault へ写す

import { Platform } from "obsidian";

interface NodeFs {
  promises: {
    readFile(path: string): Promise<Uint8Array>;
    stat(path: string): Promise<{ isFile(): boolean; size: number }>;
    copyFile(src: string, dest: string, mode?: number): Promise<void>;
    unlink(path: string): Promise<void>;
  };
  constants: { COPYFILE_EXCL: number };
}
interface NodePath {
  dirname(p: string): string;
  resolve(...p: string[]): string;
  join(...p: string[]): string;
  sep: string;
}

type NodeRequire = (id: string) => unknown;

function nodeRequire(): NodeRequire | null {
  if (!Platform.isDesktopApp) return null;
  const req = (window as unknown as { require?: NodeRequire }).require;
  return typeof req === "function" ? req : null;
}

function load<T>(id: string): T | null {
  try {
    return (nodeRequire()?.(id) as T | undefined) ?? null;
  } catch {
    return null;
  }
}

/** ドロップ・選択したファイルの、端末上の絶対パス。分からなければ null。 */
export function pathOfFile(file: File): string | null {
  if (!Platform.isDesktopApp) return null;
  const electron = load<{ webUtils?: { getPathForFile?: (f: File) => string } }>("electron");
  try {
    const p = electron?.webUtils?.getPathForFile?.(file);
    if (p) return p;
  } catch {
    // 古い Electron には webUtils が無い
  }
  const legacy = (file as File & { path?: unknown }).path;
  return typeof legacy === "string" && legacy !== "" ? legacy : null;
}

/** 相対パスの参照の上限（取り込む Markdown 1つあたり、1ファイルの大きさ） */
const MAX_RELATIVE_BYTES = 200 * 1024 * 1024;

/** base のファイルと同じフォルダを起点に、relative のファイルを読む。 */
export async function readRelativeTo(base: File, relative: string): Promise<ArrayBuffer | null> {
  const fs = load<NodeFs>("fs");
  const path = load<NodePath>("path");
  const origin = pathOfFile(base);
  if (!fs || !path || !origin) return null;
  try {
    const target = path.resolve(path.dirname(origin), relative);
    const st = await fs.promises.stat(target);
    if (!st.isFile() || st.size > MAX_RELATIVE_BYTES) return null;
    const data = await fs.promises.readFile(target);
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  } catch {
    return null;
  }
}

/** src を dest（端末上の絶対パス）へ写す。既にあれば失敗する。 */
export async function copyFileExclusive(src: string, dest: string): Promise<boolean> {
  const fs = load<NodeFs>("fs");
  if (!fs) return false;
  await fs.promises.copyFile(src, dest, fs.constants.COPYFILE_EXCL);
  return true;
}

export async function removeFile(absPath: string): Promise<void> {
  const fs = load<NodeFs>("fs");
  if (fs) await fs.promises.unlink(absPath);
}

export function joinAbsolute(base: string, vaultPath: string): string | null {
  const path = load<NodePath>("path");
  return path ? path.join(base, ...vaultPath.split("/")) : null;
}

/** この大きさ以上のファイルは、デスクトップではメモリに読み込まずに写す。 */
export const STREAM_COPY_MIN_BYTES = 16 * 1024 * 1024;
