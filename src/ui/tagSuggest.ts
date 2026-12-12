// タグ欄の補完。最近使ったタグを先に、続けて Vault にあるタグを出す。

import { AbstractInputSuggest, getAllTags, type App } from "obsidian";
import { currentTagToken, parseTags, replaceTagToken } from "../plan/tags";

const CACHE_MS = 10_000;

export class TagSuggest extends AbstractInputSuggest<string> {
  private cache: { at: number; tags: string[] } | null = null;

  constructor(
    app: App,
    private readonly input: HTMLInputElement,
    private readonly recent: () => readonly string[],
  ) {
    super(app, input);
  }

  /** Vault のタグ（使われている回数の多い順）。 */
  private vaultTags(): string[] {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.tags;
    const counts = new Map<string, number>();
    // getTags() は型定義に無いが、長く使われている。無ければ各ノートのキャッシュから数える
    const getTags = (this.app.metadataCache as unknown as { getTags?: () => Record<string, number> }).getTags;
    if (typeof getTags === "function") {
      for (const [tag, n] of Object.entries(getTags.call(this.app.metadataCache))) counts.set(tag.replace(/^#/, ""), n);
    } else {
      for (const file of this.app.vault.getMarkdownFiles()) {
        const cache = this.app.metadataCache.getFileCache(file);
        for (const tag of (cache && getAllTags(cache)) ?? []) {
          const key = tag.replace(/^#/, "");
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
    const tags = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
    this.cache = { at: Date.now(), tags };
    return tags;
  }

  protected getSuggestions(): string[] {
    const caret = this.input.selectionStart ?? this.input.value.length;
    const { token } = currentTagToken(this.input.value, caret);
    const q = token.toLowerCase();
    const already = new Set(parseTags(this.input.value).tags.map((t) => t.toLowerCase()));
    already.delete(q);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const tag of [...this.recent(), ...this.vaultTags()]) {
      const key = tag.toLowerCase();
      if (seen.has(key) || already.has(key)) continue;
      seen.add(key);
      if (q === "" || key.includes(q)) out.push(tag);
      if (out.length >= 30) break;
    }
    // 入力中の語がちょうど候補と同じなら、出さなくてよい
    return out.length === 1 && out[0]!.toLowerCase() === q ? [] : out;
  }

  renderSuggestion(tag: string, el: HTMLElement): void {
    el.setText(`#${tag}`);
  }

  selectSuggestion(tag: string): void {
    const caret = this.input.selectionStart ?? this.input.value.length;
    const next = replaceTagToken(this.input.value, caret, tag);
    this.input.value = next.value;
    this.input.setSelectionRange(next.caret, next.caret);
    this.input.dispatchEvent(new Event("input"));
    this.close();
  }
}
