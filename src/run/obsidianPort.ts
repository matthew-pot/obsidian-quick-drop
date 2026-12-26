// VaultPort のObsidian実装。ファイルの読み書きはVault APIだけで行い、adapter を直接使わない（10.3）。

import { FileSystemAdapter, normalizePath, TFile, TFolder, type App } from "obsidian";
import { copyFileExclusive, pathOfFile, readRelativeTo, removeFile, STREAM_COPY_MIN_BYTES } from "./desktop";
import { CodedError, joinPath, type FileRef, type VaultPort } from "./execute";

/** 保留項目の中身の出どころ。外部のファイルだけを渡す（保存済みの撮影・録音は getFile で引く）。 */
export type SourceLookup = (itemId: string) => File | undefined;

function parentFolderOf(path: string): string {
  const normalized = normalizePath(path);
  const idx = normalized.lastIndexOf("/");
  return idx <= 0 ? "" : normalized.slice(0, idx);
}

export class ObsidianPort implements VaultPort {
  constructor(
    private readonly app: App,
    private readonly source: SourceLookup,
  ) {}

  private file(f: FileRef): TFile {
    if (f instanceof TFile) return f;
    const found = this.app.vault.getFileByPath(f.path);
    if (!found) throw new CodedError("notFound", f.path);
    return found;
  }

  private src(itemId: string): File {
    const file = this.source(itemId);
    if (!file) throw new CodedError("sourceMissing");
    return file;
  }

  readBinary(itemId: string): Promise<ArrayBuffer> {
    return this.src(itemId).arrayBuffer();
  }

  readText(itemId: string): Promise<string> {
    return this.src(itemId).text();
  }

  resolveAttachmentPath(fileName: string, notePath: string): Promise<string> {
    return this.app.fileManager.getAvailablePathForAttachment(fileName, normalizePath(notePath));
  }

  async createBinary(path: string, data: ArrayBuffer): Promise<TFile> {
    const normalized = normalizePath(path);
    await ensureFolder(this.app, parentFolderOf(normalized));
    return this.app.vault.createBinary(normalized, data);
  }

  async createText(path: string, text: string): Promise<TFile> {
    const normalized = normalizePath(path);
    await ensureFolder(this.app, parentFolderOf(normalized));
    return this.app.vault.create(normalized, text);
  }

  writeText(f: FileRef, text: string): Promise<void> {
    return this.app.vault.modify(this.file(f), text);
  }

  getFile(path: string): TFile | null {
    return this.app.vault.getFileByPath(normalizePath(path));
  }

  link(f: FileRef, notePath: string, embed: boolean, alias?: string): string {
    const link = this.app.fileManager.generateMarkdownLink(this.file(f), normalizePath(notePath), undefined, alias);
    return embed && !link.startsWith("!") ? "!" + link : link;
  }

  processFrontMatter(f: FileRef, fn: (fm: Record<string, unknown>) => void): Promise<void> {
    return this.app.fileManager.processFrontMatter(this.file(f), fn);
  }

  async trash(f: FileRef): Promise<void> {
    // 戻り値は、型定義 1.16.0 で Promise<boolean> になった。ここでは使わない。
    await this.app.fileManager.trashFile(this.file(f));
  }

  /**
   * デスクトップで大きなファイルを、メモリに読み込まずに写す。
   * Vault API には「ファイルから写す」操作が無いため、ここだけは端末上のパスを使う
   * （FileSystemAdapter.getFullPath）。写した後、Vault が見つけるのを待って TFile として返す。
   * 見つからなければ写したものを消し、null（通常の保存）に戻す。
   */
  async copyExternal(itemId: string, path: string): Promise<TFile | null> {
    const file = this.source(itemId);
    if (!file || file.size < STREAM_COPY_MIN_BYTES) return null;
    const src = pathOfFile(file);
    const adapter: unknown = this.app.vault.adapter; // rules-allow: adapter
    if (!src || !(adapter instanceof FileSystemAdapter)) return null;
    const normalized = normalizePath(path);
    await ensureFolder(this.app, parentFolderOf(normalized));
    const dest = adapter.getFullPath(normalized);
    if (!(await copyFileExclusive(src, dest))) return null;
    const found = await waitForFile(this.app, normalized, 15000);
    if (!found) {
      await removeFile(dest).catch(() => undefined);
      return null;
    }
    return found;
  }

  readRelative(itemId: string, relativePath: string): Promise<ArrayBuffer | null> {
    const file = this.source(itemId);
    return file ? readRelativeTo(file, relativePath) : Promise.resolve(null);
  }
}

/** Vault にファイルが現れるのを待つ（外から写したファイルの取り込み）。 */
function waitForFile(app: App, path: string, timeoutMs: number): Promise<TFile | null> {
  const now = app.vault.getFileByPath(path);
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const win = activeWindow;
    const ref = app.vault.on("create", (f) => {
      if (f instanceof TFile && f.path === path) done(f);
    });
    const timer = win.setTimeout(() => done(app.vault.getFileByPath(path)), timeoutMs);
    function done(f: TFile | null) {
      win.clearTimeout(timer);
      app.vault.offref(ref);
      resolve(f);
    }
  });
}

/** ノートの保存先：設定のフォルダ、なければ getNewFileParent('')（2章）。 */
export function resolveNoteFolder(app: App, configured: string): string {
  const folder = configured.trim();
  if (folder !== "") {
    const normalized = normalizePath(folder);
    return normalized === "/" ? "" : normalized;
  }
  const parent = app.fileManager.getNewFileParent("");
  return parent.isRoot() ? "" : parent.path;
}

/** フォルダが無ければ作る（途中の階層も）。 */
export async function ensureFolder(app: App, path: string): Promise<void> {
  if (path === "" || path === "/") return;
  const normalized = normalizePath(path);
  if (normalized === "" || normalized === "/") return;
  let current = "";
  for (const part of normalized.split("/")) {
    current = current === "" ? part : `${current}/${part}`;
    const existing = app.vault.getAbstractFileByPath(current);
    if (existing instanceof TFolder) continue;
    if (existing) throw new CodedError("notFolder", current);
    await app.vault.createFolder(current);
  }
}

/** フォルダの中にある名前の一覧（連番の判定用）。 */
export function namesInFolder(app: App, path: string): string[] {
  const folder = path === "" || path === "/" ? app.vault.getRoot() : app.vault.getFolderByPath(normalizePath(path));
  return folder ? folder.children.map((c) => c.name) : [];
}

/**
 * 撮影・録音の保存（4.5）。これから作るノートのフォルダを基準に「添付ファイルの場所」で決める。
 * ノート名はまだ決まらないため、そのフォルダ内の仮のノートのパスを渡す。
 */
export async function saveCapture(app: App, noteFolder: string, fileName: string, data: ArrayBuffer): Promise<TFile> {
  await ensureFolder(app, noteFolder);
  const folderObj = noteFolder === "" ? app.vault.getRoot() : app.vault.getFolderByPath(normalizePath(noteFolder));
  const existingFile = folderObj?.children.find((c): c is TFile => c instanceof TFile);
  const sourcePath = existingFile ? existingFile.path : normalizePath(joinPath(noteFolder, "Quick Drop.md"));
  const path = await app.fileManager.getAvailablePathForAttachment(fileName, sourcePath);
  const normalized = normalizePath(path);
  await ensureFolder(app, parentFolderOf(normalized));
  return app.vault.createBinary(normalized, data);
}