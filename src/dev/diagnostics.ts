// 段階0の技術検証（11章）を実機で行うためのコマンド。開発版にだけ入る。
// 結果をノートに書き出す。手で確かめる項目はチェックリストとして並べる。

import { getLanguage, normalizePath, Notice, Platform } from "obsidian";
import { RECORDING_CANDIDATES } from "../capture/media";
import type QuickDropPlugin from "../main";
import { joinPath } from "../run/execute";
import { ensureFolder } from "../run/obsidianPort";
import { formatNow } from "../time";
import { EMPTY_VIEW_TYPE } from "../ui/injector";

function line(label: string, value: unknown): string {
  return `- ${label}：\`${typeof value === "string" ? value : JSON.stringify(value)}\``;
}

async function probeAttachmentPath(plugin: QuickDropPlugin): Promise<string[]> {
  const { app } = plugin;
  const folder = plugin.noteFolder();
  const out: string[] = [line("ノートの保存先", folder === "" ? "/" : folder)];
  try {
    await ensureFolder(app, folder);
    const missing = normalizePath(joinPath(folder, `__qd_probe_missing_${Date.now()}__.md`));
    const a = await app.fileManager.getAvailablePathForAttachment("qd-probe.png", missing);
    const temp = await app.vault.create(normalizePath(joinPath(folder, `__qd_probe_${Date.now()}__.md`)), "");
    let b = "";
    try {
      b = await app.fileManager.getAvailablePathForAttachment("qd-probe.png", temp.path);
    } finally {
      await app.fileManager.trashFile(temp);
    }
    out.push(line("ノートが無いときの保存先（A）", a));
    out.push(line("ノートがあるときの保存先（B）", b));
    out.push(
      a === b
        ? "- **判定：一致。main.ts の creationOrder を attachments-first（仕様書の既定）に戻してよい**"
        : "- **判定：不一致。ノートを先に作る順（note-first、現在の設定）のままにする**",
    );
    out.push("- 補足：「添付ファイルの場所」を「現在のファイルと同じフォルダ」「その下のサブフォルダ」に変えて、それぞれもう一度実行する。");
  } catch (e) {
    out.push(line("失敗", e instanceof Error ? e.message : String(e)));
  }
  return out;
}

function probeMedia(win: Window): string[] {
  const out: string[] = [];
  const Recorder = (win as unknown as { MediaRecorder?: typeof MediaRecorder }).MediaRecorder;
  out.push(line("MediaRecorder", Recorder ? "あり" : "なし"));
  if (Recorder) {
    for (const m of RECORDING_CANDIDATES) out.push(line(`isTypeSupported(${m})`, Recorder.isTypeSupported(m)));
  }
  out.push(line("mediaDevices.getUserMedia", typeof win.navigator.mediaDevices?.getUserMedia === "function" ? "あり" : "なし"));
  return out;
}

export function registerDiagnostics(plugin: QuickDropPlugin): void {
  plugin.addCommand({
    id: "dev-stage0-report",
    name: "（開発）段階0の技術検証レポートを作成",
    callback: async () => {
      const { app } = plugin;
      const win = activeWindow;
      const devices = await win.navigator.mediaDevices?.enumerateDevices?.().catch(() => []);
      const emptyLeaves = app.workspace.getLeavesOfType(EMPTY_VIEW_TYPE);
      const report = [
        `# Quick Drop 技術検証 ${formatNow("YYYY-MM-DD HH:mm:ss")}`,
        "",
        "## 環境",
        line("getLanguage()", getLanguage()),
        line("解決した言語", plugin.i18n.locale),
        line("Platform", {
          isDesktopApp: Platform.isDesktopApp,
          isMobileApp: Platform.isMobileApp,
          isMacOS: Platform.isMacOS,
          isWin: Platform.isWin,
          isIosApp: Platform.isIosApp,
          isAndroidApp: Platform.isAndroidApp,
          isTablet: Platform.isTablet,
        }),
        line("userAgent", win.navigator.userAgent),
        "",
        "## 1. 新規タブへの差し込み（検証項目1）",
        line("新規タブ（empty）の数", emptyLeaves.length),
        line("差し込み済みの部品の数", plugin.injector.count),
        line("contentEl がある新規タブの数", emptyLeaves.filter((l) => (l.view as unknown as { contentEl?: unknown }).contentEl instanceof HTMLElement).length),
        line("差し込みの失敗", plugin.injector.injectionFailed),
        "- [ ] タブを開く・閉じる・分割するを10回ほど繰り返し、上の2つの数が常に一致する",
        "",
        "## 2〜3. ドラッグ（検証項目2、3）",
        line("直近のドラッグ", plugin.devLog.drag ?? "まだない"),
        line("直近のドロップ", plugin.devLog.drop ?? "まだない"),
        "- [ ] Finderから3件をドロップゾーンに重ねたとき、itemsDuringDrag が 3 になる（Mac、iPad）",
        "- [ ] タブをドロップゾーンの上に落として、標準どおり移動・分割できる",
        "- [ ] ドロップしたとき、Obsidian標準の取り込み（ファイルが開く、Vaultに入る）が二重に走らない",
        "",
        "## 4. ノートを作る前の添付の保存先（検証項目4）",
        ...(await probeAttachmentPath(plugin)),
        "",
        "## 5〜6. 録音とカメラ（検証項目5、6）",
        ...probeMedia(win),
        line("入出力の機器（種類ごとの数）", (devices ?? []).reduce<Record<string, number>>((acc, d) => ((acc[d.kind] = (acc[d.kind] ?? 0) + 1), acc), {})),
        "- [ ] Macで録音でき、`.m4a` で保存される",
        "- [ ] Macの録音をiPhoneで、iPhoneの録音をMacで再生できる",
        "- [ ] Macでカメラを開くと、2秒後に「カメラ映像を受け取れません」と出る（または映像が届く）。閉じると使用中表示が消える",
        "",
        "## 7、9. iPhone（検証項目7、9）",
        "- [ ] 「+」→「写真を撮る」でカメラAppが開く。保存された名前と形式：",
        "- [ ] 写真ライブラリからの選択でHEICかJPEGか：",
        "- [ ] 100MB級のファイルを保存できる",
        "",
      ].join("\n");
      const path = normalizePath(`Quick Drop 技術検証 ${formatNow("YYYY-MM-DD HHmmss")}.md`);
      const file = await app.vault.create(path, report);
      await app.workspace.getLeaf("tab").openFile(file);
      new Notice("Quick Drop：技術検証レポートを作成しました");
    },
  });
}
