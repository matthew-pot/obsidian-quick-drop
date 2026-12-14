// HEIC・HEIF（iPhone の写真）を JPEG に変換する。
// Obsidian は HEIC を埋め込めないため、変換できればノートに写真が表示される。
// 変換できるかは端末しだい（iOS・iPadOS・macOS の WebKit は読めるが、Chromium の Electron は読めない）。
// 変換できなければ null を返し、呼び出し側は元のまま（リンクとして）扱う。元のファイルは変えない。
// img と canvas は画面に置かず変換にだけ使うので、Obsidian の createEl() で作る（どの document で作っても同じ）。

import { splitExtension } from "../plan/kinds";

export function isHeic(name: string, mime: string): boolean {
  const ext = splitExtension(name).ext.toLowerCase();
  return ext === "heic" || ext === "heif" || /^image\/hei[cf]/i.test(mime);
}

async function decode(win: Window, blob: Blob): Promise<CanvasImageSource & { width: number; height: number } | null> {
  const create = (win as unknown as { createImageBitmap?: (b: Blob) => Promise<ImageBitmap> }).createImageBitmap;
  if (typeof create === "function") {
    try {
      return await create.call(win, blob);
    } catch {
      // 次の方法を試す
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = createEl("img");
    img.src = url;
    await img.decode();
    return img.naturalWidth > 0 ? Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight }) : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function convertHeicToJpeg(win: Window, file: File): Promise<File | null> {
  const image = await decode(win, file);
  if (!image || image.width === 0 || image.height === 0) return null;
  const canvas = createEl("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  if ("close" in image && typeof image.close === "function") image.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob || blob.size === 0) return null;
  const name = `${splitExtension(file.name).base}.jpg`;
  return new File([blob], name, { type: "image/jpeg", lastModified: file.lastModified });
}
