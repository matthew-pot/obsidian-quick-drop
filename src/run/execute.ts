// 10.1 実行：計画を5.6の手順でVaultに書く。Vaultへの操作は VaultPort を通す（試験では偽物に差し替える）。

import { mergeFrontmatter } from "../plan/frontmatter";
import { splitExtension } from "../plan/kinds";
import { findLocalRefs, replaceRefs } from "../plan/mdlinks";
import { joinName, makeName } from "../plan/names";
import type { Plan, PlannedUnit } from "../plan/plan";
import { composeBody, insertAfterFrontmatter, renderTemplate, templateUsesMemo } from "../plan/template";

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
  /** 利用者のリンク設定に従ったリンク。embed なら先頭に「!」を付ける。alias は表示する文字 */
  link(file: FileRef, notePath: string, embed: boolean, alias?: string): string;
  processFrontMatter(file: FileRef, fn: (fm: Record<string, unknown>) => void): Promise<void>;
  trash(file: FileRef): Promise<void>;
  /**
   * 外部のファイルを、メモリに読み込まずに path へ写す（デスクトップのみ）。
   * できないときは null を返し、呼び出し側が readBinary と createBinary で保存する。
   */
  copyExternal?(itemId: string, path: string): Promise<FileRef | null>;
  /**
   * 取り込む Markdown の元の場所から相対パスでファイルを読む（デスクトップのみ）。
   * 読めないときは null。
   */
  readRelative?(itemId: string, relativePath: string): Promise<ArrayBuffer | null>;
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
  /** 単位ごとに created を決めるとき（元のファイルの日時を使う設定）。あれば created より優先する */
  createdFor?: (unit: PlannedUnit) => Promise<string | null>;
  order: CreationOrder;
  /** メモ欄の内容。本文の先頭（取り込む Markdown ではフロントマターの後）に入れる */
  memo?: string;
  /** ノートのテンプレート（中身）。null・空なら使わない。取り込む Markdown には使わない */
  template?: string | null;
  /** テンプレートの {{date}} などに使う。無ければ ISO 形式の日付 */
  formatDate?: (format: string) => string;
  /** テンプレートの {{source}}：単位の元のファイル名 */
  sourceNames?: (unit: PlannedUnit) => string[];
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
  if (typeof e === "object" && e !== null && "message" in e && typeof e.message === "string") {
    return e.message;
  }
  return String(e);
}

/** 取り込む Markdown が相対パスで参照しているファイルを添付として保存し、リンクを書き換える。 */
async function importAssets(
  port: VaultPort,
  itemId: string,
  text: string,
  doc: FileRef,
  created: FileRef[],
): Promise<string> {
  if (!port.readRelative) return text;
  const refs = findLocalRefs(text);
  if (refs.length === 0) return text;
  const saved = new Map<string, FileRef>();
  for (const ref of refs) {
    if (saved.has(ref.target)) continue;
    const data = await port.readRelative(itemId, ref.target);
    if (!data) continue;
    const split = splitExtension(ref.target.split("/").pop() ?? ref.target);
    const { base, ext } = makeName(split.base, split.ext, "attachment");
    const path = await port.resolveAttachmentPath(joinName(base, ext), doc.path);
    const file = await port.createBinary(path, data);
    created.push(file);
    saved.set(ref.target, file);
  }
  if (saved.size === 0) return text;
  return replaceRefs(text, refs, (ref) => {
    const file = saved.get(ref.target);
    return file ? port.link(file, doc.path, ref.embed, ref.alias) : null;
  });
}

async function writeImported(port: VaultPort, itemId: string, path: string, memo: string, created: FileRef[]): Promise<FileRef> {
  const rawText = await port.readText(itemId);
  const text = insertAfterFrontmatter(rawText.replace(/^\uFEFF/, ""), memo);
  const file = await port.createText(path, text);
  created.push(file);
  const rewritten = await importAssets(port, itemId, text, file, created);
  if (rewritten !== text) await port.writeText(file, rewritten);
  return file;
}

function baseName(fileName: string): string {
  return fileName.replace(/\.md$/i, "");
}

async function runUnit(port: VaultPort, unit: PlannedUnit, opts: ExecuteOptions, created: FileRef[]): Promise<FileRef> {
  const notePath = joinPath(opts.noteFolder, unit.noteFileName);
  const memo = opts.memo?.trim() ?? "";
  const createdValue = opts.createdFor ? await opts.createdFor(unit) : opts.created;
  const writeMeta = (note: FileRef) => port.processFrontMatter(note, (fm) => mergeFrontmatter(fm, opts.tags, createdValue));

  if (unit.kind === "import") {
    const note = await writeImported(port, unit.importItemId!, notePath, memo, created);
    await writeMeta(note);
    return note;
  }

  let note: FileRef | undefined;
  if (opts.order === "note-first") {
    note = await port.createText(notePath, "");
    created.push(note);
  }

  const parts: string[] = [];
  for (const a of unit.attachments) {
    if (a.mode === "text") {
      if (a.text !== "") parts.push(a.text);
      continue;
    }
    let file: FileRef;
    if (a.mode === "existing") {
      const found = port.getFile(a.path);
      if (!found) throw new CodedError("notFound", a.path);
      file = found;
    } else if (a.mode === "note-copy") {
      file = await writeImported(port, a.itemId, joinPath(opts.noteFolder, a.fileName), "", created);
    } else {
      const source = note ? note.path : notePath;
      if (port.copyExternal) {
        // 直接コピーは保存先が先に要る。できなければ読み込んで保存する
        const path = await port.resolveAttachmentPath(a.fileName, source);
        file = (await port.copyExternal(a.itemId, path)) ?? (await port.createBinary(path, await port.readBinary(a.itemId)));
      } else {
        const data = await port.readBinary(a.itemId);
        const path = await port.resolveAttachmentPath(a.fileName, source);
        file = await port.createBinary(path, data);
      }
      created.push(file);
    }
    parts.push(port.link(file, note ? note.path : notePath, a.embed));
  }

  const template = opts.template?.trim() ? opts.template : null;
  // ファイルの無いノートではメモが唯一の中身なので、テンプレートに {{memo}} が無ければ {{content}} として入れる
  const memoAsContent = template !== null && unit.itemIds.length === 0 && !templateUsesMemo(template);
  const content = memoAsContent ? memo : parts.join("\n\n");
  const body = template
    ? renderTemplate(template, {
        title: baseName(unit.noteFileName),
        content,
        memo,
        tags: opts.tags,
        sources: opts.sourceNames?.(unit) ?? [],
        formatDate: opts.formatDate ?? (() => new Date().toISOString().slice(0, 10)),
      })
    : composeBody(memo, content);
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