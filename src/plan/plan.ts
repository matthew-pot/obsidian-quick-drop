// 10.1 計画：保留リスト・入力・既存の名前から、「どのノートをどの名前で作り、何を埋め込むか」を決める。
// Obsidianに依存しない純粋関数。5.1、5.2、5.4の規則をここに集める。

import { classify, isEmbeddable, splitExtension } from "./kinds";
import { claimUnique, joinName, makeName, nameKey } from "./names";
import { bodyForText, titleForText } from "./text";

export interface PlanItem {
  id: string;
  /** 元のファイル名（拡張子を含む） */
  name: string;
  mime: string;
  size: number;
  /** 撮影・録音でVaultに保存済みのとき、またはVaultに同じファイルがあって使い回すとき、そのパス */
  savedPath?: string;
  /** ドロップ・貼り付けされた文字やURL。あれば本文に入れる */
  text?: string;
}

export interface PlanInput {
  items: readonly PlanItem[];
  merge: boolean;
  /** タイトル欄の入力（そのまま） */
  title: string;
  /** メモ欄の入力（そのまま）。ファイルが無いときだけ、ノートを作るかとタイトルを決めるのに使う */
  memo?: string;
  /** 自動タイトル（日時を書式化した文字列） */
  autoTitle: string;
  /** ノートのフォルダに既にある名前（拡張子を含む） */
  existingNames: Iterable<string>;
}

export type PlannedAttachment =
  /** 添付として「添付ファイルの場所」に保存する。fileName の連番は保存時にObsidianが付ける */
  | { itemId: string; mode: "attachment"; fileName: string; embed: boolean }
  /** 撮影・録音で保存済み。保存しない */
  | { itemId: string; mode: "existing"; path: string; embed: boolean }
  /** まとめるときのMarkdown：ノートのフォルダに複製して埋め込む。fileName は連番済み */
  | { itemId: string; mode: "note-copy"; fileName: string; embed: true }
  /** 文字やURL：本文にそのまま入れる */
  | { itemId: string; mode: "text"; text: string; embed: false };

export interface PlannedUnit {
  /** この単位に含まれる保留項目。タイトルやメモだけで作るノートでは空 */
  itemIds: string[];
  /** ノートのファイル名（.md を含む、連番済み） */
  noteFileName: string;
  /** compose：添付を並べた本文で作る。import：Markdownの中身をそのままノートにする */
  kind: "compose" | "import";
  attachments: PlannedAttachment[];
  importItemId?: string;
}

export interface Plan {
  units: PlannedUnit[];
  /** タイトル欄に入力があったのに、分けて作るため使わなかった */
  titleIgnored: boolean;
}

/** ファイルが無くても、タイトルかメモがあればノートを作れる（タグだけでは作らない）。 */
export function hasNoteText(draft: { title: string; memo: string }): boolean {
  return draft.title.trim() !== "" || draft.memo.trim() !== "";
}

/** 3.3：タイトル欄をマスクするか。 */
export function isTitleMasked(count: number, merge: boolean): boolean {
  return !merge && count >= 2;
}

function noteName(raw: string, autoTitle: string, taken: Set<string>): string {
  const { base, ext } = makeName(raw, "md", autoTitle);
  return joinName(claimUnique(base, ext, taken), ext);
}

function attachmentFor(item: PlanItem, autoTitle: string, taken: Set<string>): PlannedAttachment {
  if (item.text !== undefined) return { itemId: item.id, mode: "text", text: bodyForText(item.text), embed: false };
  const kind = classify(item.name, item.mime);
  if (item.savedPath !== undefined) {
    return { itemId: item.id, mode: "existing", path: item.savedPath, embed: isEmbeddable(kind) };
  }
  const split = splitExtension(item.name);
  if (kind === "markdown") {
    return { itemId: item.id, mode: "note-copy", fileName: noteName(split.base, autoTitle, taken), embed: true };
  }
  const { base, ext } = makeName(split.base, split.ext, autoTitle);
  // 元は Markdown でないのに拡張子サニタイズの結果 "md" になった場合、ノートとの衝突を防ぐ
  const safeExt = ext.toLowerCase() === "md" ? "" : ext;
  return { itemId: item.id, mode: "attachment", fileName: joinName(base, safeExt), embed: isEmbeddable(kind) };
}

/** 1つのファイルから1つのノートを作る単位（1件のとき、分けて作るとき）。 */
function singleUnit(item: PlanItem, title: string, autoTitle: string, taken: Set<string>): PlannedUnit {
  const raw = title !== "" ? title : item.text !== undefined ? titleForText(item.text) : splitExtension(item.name).base;
  const isMarkdown = item.text === undefined && item.savedPath === undefined && classify(item.name, item.mime) === "markdown";
  const noteFileName = noteName(raw, autoTitle, taken);
  if (isMarkdown) {
    return { itemIds: [item.id], noteFileName, kind: "import", attachments: [], importItemId: item.id };
  }
  return { itemIds: [item.id], noteFileName, kind: "compose", attachments: [attachmentFor(item, autoTitle, taken)] };
}

export function buildPlan(input: PlanInput): Plan {
  const taken = new Set<string>();
  for (const n of input.existingNames) taken.add(nameKey(n));
  const title = input.title.trim();
  const { items } = input;

  if (items.length === 0) {
    const memo = input.memo ?? "";
    if (!hasNoteText({ title, memo })) return { units: [], titleIgnored: false };
    // メモだけのときは、貼り付けた文字と同じ規則でタイトルを付ける
    const noteFileName = noteName(title !== "" ? title : titleForText(memo), input.autoTitle, taken);
    return { units: [{ itemIds: [], noteFileName, kind: "compose", attachments: [] }], titleIgnored: false };
  }

  if (items.length === 1) {
    return { units: [singleUnit(items[0]!, title, input.autoTitle, taken)], titleIgnored: false };
  }

  if (input.merge) {
    // まとめたノートの名前を先に確保し、その後に複製するMarkdownの名前を確保する
    const noteFileName = noteName(title !== "" ? title : input.autoTitle, input.autoTitle, taken);
    const attachments = items.map((item) => attachmentFor(item, input.autoTitle, taken));
    return {
      units: [{ itemIds: items.map((i) => i.id), noteFileName, kind: "compose", attachments }],
      titleIgnored: false,
    };
  }

  return {
    units: items.map((item) => singleUnit(item, "", input.autoTitle, taken)),
    titleIgnored: title !== "",
  };
}

/** 7章：大きなファイルの確認の対象（保存済みの撮影・録音は除く）。 */
export function largeItems(items: readonly PlanItem[], thresholdBytes: number): PlanItem[] {
  return items.filter((i) => i.savedPath === undefined && i.text === undefined && i.size > thresholdBytes);
}

/** 3.2：同じものとみなす鍵（名前・サイズ・更新日時）。 */
export function fingerprint(name: string, size: number, lastModified: number): string {
  return `${name.normalize("NFC")}\u0000${size}\u0000${lastModified}`;
}