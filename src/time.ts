// 日時の書式化。Obsidian が同梱する moment を、この1か所だけで使う。
//
// obsidian の型定義は moment の型を `moment` パッケージから読む。そのパッケージが無い環境
// （コミュニティのレビューの検査など）では moment が error 型になり、呼び出すたびに
// no-unsafe-* の警告が出る。ここで使う形（今の時刻を書式化する）だけの型に置き換えて、
// 型の有無に左右されないようにする。

import { moment } from "obsidian";

interface Formattable {
  format(format: string): string;
}

const now = moment as unknown as (input?: number) => Formattable;

/** 今の時刻を moment の書式で文字列にする。 */
export function formatNow(format: string): string {
  return now().format(format);
}

/** 時刻（ミリ秒）を moment の書式で文字列にする。 */
export function formatTime(ms: number, format: string): string {
  return now(ms).format(format);
}
