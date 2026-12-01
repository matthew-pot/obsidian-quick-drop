// 8章：表示言語の解決。純粋関数。

// コードは Obsidian の公式翻訳リポジトリ（obsidianmd/obsidian-translations）の表記に合わせる
export const SUPPORTED_LOCALES = [
  "en", "ja", "zh", "zh-TW", "ko", "fr", "de", "es", "pt-BR", "it", "id", "tr", "uk", "vi", "ru",
] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/**
 * getLanguage() の戻り値を対応言語に対応づける。大文字小文字は区別しない。
 * 上記以外（ポルトガル語 pt を含む）は英語にする。
 */
export function resolveLocale(code: string | null | undefined): Locale {
  if (!code) return "en";
  const lower = code.toLowerCase();
  return SUPPORTED_LOCALES.find((l) => l.toLowerCase() === lower) ?? "en";
}
