// 撮影・録音の共通部分。

/** 4.5：録音の形式。audio/mp4（m4a）を優先し、だめなら audio/webm。 */
export const RECORDING_CANDIDATES = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];

export function pickRecordingMime(isSupported: (mime: string) => boolean): string | undefined {
  return RECORDING_CANDIDATES.find((m) => {
    try {
      return isSupported(m);
    } catch {
      return false;
    }
  });
}

/** MIMEタイプから拡張子を決める。 */
export function extensionForMime(mime: string, fallback: string): string {
  const m = mime.toLowerCase();
  if (m.startsWith("audio/mp4") || m.startsWith("audio/x-m4a") || m.startsWith("audio/aac")) return "m4a";
  if (m.startsWith("audio/webm")) return "webm";
  if (m.startsWith("audio/ogg")) return "ogg";
  if (m.startsWith("audio/wav") || m.startsWith("audio/x-wav")) return "wav";
  if (m === "image/jpeg") return "jpg";
  if (m === "image/png") return "png";
  if (m === "image/heic") return "heic";
  if (m === "image/heif") return "heif";
  if (m === "image/webp") return "webp";
  if (m.startsWith("video/mp4")) return "mp4";
  if (m.startsWith("video/quicktime")) return "mov";
  if (m.startsWith("video/webm")) return "webm";
  return fallback;
}

/** getUserMedia の失敗を、利用者に示す種類に分ける。 */
export function mediaErrorKind(e: unknown): "denied" | "unavailable" {
  const name = (e as { name?: string } | null)?.name ?? "";
  return name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable";
}

export function stopStream(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((t) => t.stop());
}
