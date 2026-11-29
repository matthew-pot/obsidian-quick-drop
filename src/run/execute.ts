// 10.1 実行：計画を5.6の手順でVaultに書く。Vaultへの操作は VaultPort を通す（試験では偽物に差し替える）。

import { mergeFrontmatter } from "../plan/frontmatter";
import type { Plan, PlannedUnit } from "../plan/plan";

export interface FileRef {
  path: string;
}

export interface VaultPort {
  /** 保留項目（外部のファイル）の中身を読む */
  readBinary(itemId: string): Promise<ArrayBuffer>;
  readText(itemId: string): Promise<string>;
  /** 添付の保存先を決める（「添付ファイルの場所」設定と連番）。必ず1件ずつ呼ぶ */
  resolveAttachmentPath(fileName: string, notePath: string): Promise<string>;
  createBinary(path: string, data: ArrayBuffer): Promise<FileRef>;
  createText(path: string, text: string): Promise<FileRef>;
  writeText(file: FileRef, text: string): Promise<void>;
  /** 保存済み（撮影・録音）のファイルを得る。無ければ null */
  getFile(path: string): FileRef | null;
  /** 利用者のリンク設定に従ったリンク。embed なら先頭に「!」を付ける */
  link(file: FileRef, notePath: string, embed: boolean): string;
  processFrontMatter(file: FileRef, fn: (fm: Record<string, unknown>) => void): Promise<void>;
  trash(file: FileRef): Promise<void>;
}

/**
 * attachments-first：添付を先に、ノートを後に作る（既定。失敗しても中身のないノートが残らない）。
 * note-first：ノートを空で先に作る（ノートが無いと添付の保存先を決められない場合の切り替え先、5.6）。
 */
export type CreationOrder = "attachments-first" | "note-first";

export interface ExecuteOptions {
  noteFolder: string;
  tags: readonly string[];
  /** created に書く値。書かないなら null */
  created: string | null;
  order: CreationOrder;
  onProgress?: (done: number, total: number) => void;
}

export interface UnitResult {
  unit: PlannedUnit;
  ok: boolean;
  note?: FileRef;
  error?: string;
  /** 失敗がこのプラグイン自身の判定によるとき、その種類とパス */
  errorCode?: ErrorCode;
  errorPath?: string;
  /** 取り消しに失敗して残ったファイルのパス */
  leftovers: string[];
}

export function joinPath(folder: string, name: string): string {
  const f = folder.replace(/^\/+|\/+$/g, "");
  return f === "" ? name : `${f}/${name}`;
}

export type ErrorCode = "notFound" | "notFolder" | "sourceMissing";

/** 画面側で利用者の言語の文言に直せるよう、種類とパスを持たせた失敗。 */
export class CodedError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly path = "",
  ) {
    super(path === "" ? code : `${code}: ${path}`);
    this.name = "CodedError";
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "object" && e !== null && "message" in e && typeof (e as { message: unknown }).message === "string") {
    return (e as { message: string }).message;
  }
  return String(e);
}

async function runUnit(port: VaultPort, unit: PlannedUnit, opts: ExecuteOptions, created: FileRef[]): Promise<FileRef> {
  const notePath = joinPath(opts.noteFolder, unit.noteFileName);
  const writeMeta = (note: FileRef) =>
    port.processFrontMatter(note, (fm) => mergeFrontmatter(fm, opts.tags, opts.created));

  if (unit.kind === "import") {
    const rawText = await port.readText(unit.importItemId!);
    const text = rawText.replace(/^\uFEFF/, "");
    const note = await port.createText(notePath, text);
    created.push(note);
    await writeMeta(note);
    return note;
  }

  let note: FileRef | undefined;
  if (opts.order === "note-first") {
    note = await port.createText(notePath, "");
    created.push(note);
  }

  const links: string[] = [];
  for (const a of unit.attachments) {
    let file: FileRef;
    if (a.mode === "existing") {
      const found = port.getFile(a.path);
      if (!found) throw new CodedError("notFound", a.path);
      file = found;
    } else if (a.mode === "note-copy") {
      const rawText = await port.readText(a.itemId);
      const text = rawText.replace(/^\uFEFF/, "");
      file = await port.createText(joinPath(opts.noteFolder, a.fileName), text);
      created.push(file);
    } else {
      const data = await port.readBinary(a.itemId);
      const path = await port.resolveAttachmentPath(a.fileName, note ? note.path : notePath);
      file = await port.createBinary(path, data);
      created.push(file);
    }
    links.push(port.link(file, note ? note.path : notePath, a.embed));
  }

  const body = links.length > 0 ? links.join("\n\n") + "\n" : "";
  if (note) {
    await port.writeText(note, body);
  } else {
    note = await port.createText(notePath, body);
    created.push(note);
  }
  await writeMeta(note);
  return note;
}

/**
 * 作成単位ごとに、全部作るか全部取り消すかのどちらかにする。
 * 単位どうしも単位の中のファイルどうしも並行させない。1つが失敗しても残りは続ける。
 */
export async function executePlan(port: VaultPort, plan: Plan, opts: ExecuteOptions): Promise<UnitResult[]> {
  const results: UnitResult[] = [];
  const total = plan.units.length;
  opts.onProgress?.(0, total);
  for (const unit of plan.units) {
    const created: FileRef[] = [];
    try {
      const note = await runUnit(port, unit, opts, created);
      results.push({ unit, ok: true, note, leftovers: [] });
    } catch (e) {
      const leftovers: string[] = [];
      // 新しく作ったものだけを、作った順の逆に取り消す
      for (const f of created.reverse()) {
        try {
          await port.trash(f);
        } catch {
          leftovers.push(f.path);
        }
      }
      results.push({
        unit,
        ok: false,
        error: errorMessage(e),
        ...(e instanceof CodedError ? { errorCode: e.code, errorPath: e.path } : {}),
        leftovers,
      });
    }
    opts.onProgress?.(results.length, total);
  }
  return results;
}