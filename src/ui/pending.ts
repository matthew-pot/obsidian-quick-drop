// 保留リストと入力中の内容（下書き）を、タブではなくプラグインに持たせる。
// 0.1.x ではタブ（DropPanel）ごとに持っていたため、新規タブにノートを開いた・タブを閉じたなどで
// 部品が外れると、リストが確認なしに消え、撮影・録音した保存済みのファイルがどのノートにも属さず残った。
// ここに持たせることで、部品が作り直されても同じリストと下書きが戻る。
// 撮影・録音（Vaultに保存済み）の項目は data.json にも書き、Obsidianを再起動しても戻す。

import { hasNoteText } from "../plan/plan";

export interface Entry {
  id: string;
  name: string;
  size: number;
  mime: string;
  lastModified: number;
  /** 外部のファイル（読むだけで、移動も削除もしない） */
  file?: File;
  /** 撮影・録音でVaultに保存済みのとき、そのパス */
  savedPath?: string;
  /** ドロップ・貼り付けされた文字やURL */
  text?: string;
  /** Vault に同じ中身のファイルがあり、複製せずにそれを使うとき、そのパス */
  reusePath?: string;
  error?: string;
}

export type NewEntry = Omit<Entry, "id">;

/** data.json に残す撮影・録音の項目。 */
export interface StoredCapture {
  name: string;
  size: number;
  mime: string;
  lastModified: number;
  savedPath: string;
}

export interface Draft {
  title: string;
  tags: string;
  memo: string;
  merge: boolean;
}

export function sanitizeStoredCaptures(raw: unknown): StoredCapture[] {
  if (!Array.isArray(raw)) return [];
  const out: StoredCapture[] = [];
  for (const r of raw as unknown[]) {
    if (typeof r !== "object" || r === null) continue;
    const o = r as Record<string, unknown>;
    if (typeof o.savedPath !== "string" || o.savedPath === "" || typeof o.name !== "string") continue;
    out.push({
      name: o.name,
      size: typeof o.size === "number" ? o.size : 0,
      mime: typeof o.mime === "string" ? o.mime : "",
      lastModified: typeof o.lastModified === "number" ? o.lastModified : 0,
      savedPath: o.savedPath,
    });
  }
  return out;
}

export class PendingStore {
  entries: Entry[] = [];
  draft: Draft;
  /** 下書きが変わるたびに増える。部品は自分以外が変えたときだけ入力欄に写す */
  draftRev = 0;
  draftOrigin: unknown = null;
  /** 作成中か。どの部品から始めても1回ずつ順に行う */
  creating = false;
  private queue: Promise<void> = Promise.resolve();
  private seq = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    mergeDefault: boolean,
    /** 撮影・録音の項目が変わったときに呼ぶ（data.json への保存） */
    private readonly persist: (captures: StoredCapture[]) => void = () => undefined,
  ) {
    this.draft = { title: "", tags: "", memo: "", merge: mergeDefault };
  }

  /** 今ノートを作れるか：一覧に項目があるか、タイトルかメモが入力されている。 */
  get canCreate(): boolean {
    return !this.creating && (this.entries.length > 0 || hasNoteText(this.draft));
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** 部品すべてに描き直しを頼む。 */
  changed(): void {
    for (const fn of [...this.listeners]) fn();
  }

  nextId(): string {
    return String(++this.seq);
  }

  setEntries(entries: Entry[]): void {
    const before = this.captureKey();
    this.entries = entries;
    if (this.captureKey() !== before) this.persist(this.captures());
    this.changed();
  }

  /** 撮影・録音の項目（保存済み）だけを、data.json に書く形で返す。 */
  captures(): StoredCapture[] {
    return this.entries
      .filter((e): e is Entry & { savedPath: string } => typeof e.savedPath === "string")
      .map(({ name, size, mime, lastModified, savedPath }) => ({ name, size, mime, lastModified, savedPath }));
  }

  private captureKey(): string {
    return this.captures()
      .map((c) => c.savedPath)
      .join("\u0000");
  }

  /** 起動時：前回の撮影・録音の項目を戻す。exists で無くなったものは除く。 */
  restore(captures: StoredCapture[], exists: (path: string) => boolean): void {
    const restored = captures.filter((c) => exists(c.savedPath)).map((c) => ({ ...c, id: this.nextId() }));
    this.entries = [...restored, ...this.entries];
    if (restored.length !== captures.length) this.persist(this.captures());
    this.changed();
  }

  /** Vault でファイルの名前が変わった・消えたとき、保存済みの項目を合わせる。 */
  onVaultRename(oldPath: string, newPath: string, newName: string): void {
    let hit = false;
    for (const e of this.entries) {
      if (e.savedPath === oldPath) {
        e.savedPath = newPath;
        e.name = newName;
        hit = true;
      }
    }
    if (hit) {
      this.persist(this.captures());
      this.changed();
    }
  }

  onVaultDelete(path: string): void {
    if (!this.entries.some((e) => e.savedPath === path)) return;
    // 作成中は計画が項目を参照しているため外さない。作成側が「見つからない」として扱う
    if (this.creating) return;
    this.setEntries(this.entries.filter((e) => e.savedPath !== path));
  }

  /** 作成を1回ずつ順に行う（連打や、作成中のすぐ作成、別のタブからの作成による重複を防ぐ）。 */
  enqueue(task: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(task).catch((e) => console.error("Quick Drop", e));
    return this.queue;
  }

  /** 部品の入力で下書きが変わった。origin はその部品。 */
  draftChanged(origin: unknown): void {
    this.draftRev++;
    this.draftOrigin = origin;
    this.changed();
  }

  resetDraft(mergeDefault: boolean): void {
    this.draft = { title: "", tags: "", memo: "", merge: mergeDefault };
    this.draftRev++;
    this.draftOrigin = null;
    this.changed();
  }
}
