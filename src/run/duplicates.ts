// Vault に同じ中身のファイルが既にあるかを調べる。大きさが同じものだけ中身（SHA-256）を比べる。

import type { App, TFile } from "obsidian";

/** これより大きいファイルは調べない（比べるのに時間がかかるため）。 */
const MAX_CHECK_BYTES = 200 * 1024 * 1024;

async function sha256(data: ArrayBuffer): Promise<string | null> {
  const subtle = activeWindow.crypto?.subtle;
  if (!subtle) return null;
  const digest = await subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface DuplicateCandidate {
  id: string;
  file: File;
}

/** 項目の id から、同じ中身の Vault のファイルのパスへの対応。 */
export async function findVaultDuplicates(app: App, items: readonly DuplicateCandidate[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const targets = items.filter((i) => i.file.size > 0 && i.file.size <= MAX_CHECK_BYTES);
  if (targets.length === 0) return found;
  const bySize = new Map<number, TFile[]>();
  for (const f of app.vault.getFiles()) {
    if (f.extension.toLowerCase() === "md") continue;
    const list = bySize.get(f.stat.size);
    if (list) list.push(f);
    else bySize.set(f.stat.size, [f]);
  }
  const vaultHashes = new Map<string, string | null>();
  for (const item of targets) {
    const candidates = bySize.get(item.file.size);
    if (!candidates) continue;
    const hash = await sha256(await item.file.arrayBuffer());
    if (!hash) return found;
    for (const c of candidates) {
      if (!vaultHashes.has(c.path)) vaultHashes.set(c.path, await sha256(await app.vault.readBinary(c)));
      if (vaultHashes.get(c.path) === hash) {
        found.set(item.id, c.path);
        break;
      }
    }
  }
  return found;
}
