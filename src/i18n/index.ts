// 8章：文言の取得。Obsidianに依存しない（言語コードは呼び出し側が渡す）。

import { de } from "./de";
import { en, type Dictionary, type MessageKey, type PluralForms } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { id } from "./id";
import { it } from "./it";
import { ja } from "./ja";
import { ko } from "./ko";
import { resolveLocale, type Locale } from "./locale";
import { ptBR } from "./pt-BR";
import { ru } from "./ru";
import { tr } from "./tr";
import { uk } from "./uk";
import { vi } from "./vi";
import { zh } from "./zh";
import { zhTW } from "./zh-TW";

const DICTIONARIES: Record<Locale, Partial<Dictionary>> = {
  en,
  ja,
  zh,
  "zh-TW": zhTW,
  ko,
  fr,
  de,
  es,
  "pt-BR": ptBR,
  it,
  id,
  tr,
  uk,
  vi,
  ru,
};

export type Vars = Record<string, string | number>;

export class Translator {
  readonly locale: Locale;
  private readonly dict: Partial<Dictionary>;
  private readonly plural: Intl.PluralRules;

  constructor(languageCode: string | null | undefined) {
    this.locale = resolveLocale(languageCode);
    this.dict = DICTIONARIES[this.locale];
    this.plural = new Intl.PluralRules(this.locale);
  }

  /** 分割代入して使えるよう、矢印関数にしておく。 */
  readonly t = (key: MessageKey, vars: Vars = {}): string => {
    // 実行時にキーが欠けていたら英語で補う
    const value = this.dict[key] ?? en[key];
    let text: string;
    if (typeof value === "string") {
      text = value;
    } else {
      const count = Number(vars.count ?? 0);
      // その言語の分類（one・few・many など）の形を使い、無ければ other にする
      const forms = value as PluralForms;
      text = forms[this.plural.select(count)] ?? forms.other;
    }
    return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
  };
}
