// JPEG の EXIF から撮影日時（DateTimeOriginal）を読む。純粋関数。
// 先頭の一部（64KB程度）だけを渡せばよい。読めなければ null。

const TAG_EXIF_IFD = 0x8769;
const TAG_DATETIME = 0x0132;
const TAG_DATETIME_ORIGINAL = 0x9003;

function readAscii(view: DataView, offset: number, length: number): string {
  let s = "";
  for (let i = 0; i < length && offset + i < view.byteLength; i++) {
    const c = view.getUint8(offset + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

/** "YYYY:MM:DD HH:MM:SS" を、端末の時刻の Date にする（EXIF の日時は時差を持たない）。 */
export function parseExifDate(s: string): Date | null {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const date = new Date(y, mo - 1, d, h, mi, se);
  return Number.isNaN(date.getTime()) ? null : date;
}

function findInIfd(view: DataView, tiff: number, ifd: number, little: boolean, tag: number): number | null {
  if (tiff + ifd + 2 > view.byteLength) return null;
  const count = view.getUint16(tiff + ifd, little);
  for (let i = 0; i < count; i++) {
    const entry = tiff + ifd + 2 + i * 12;
    if (entry + 12 > view.byteLength) return null;
    if (view.getUint16(entry, little) === tag) return entry;
  }
  return null;
}

function asciiAt(view: DataView, tiff: number, entry: number, little: boolean): string {
  const count = view.getUint32(entry + 4, little);
  const offset = count <= 4 ? entry + 8 : tiff + view.getUint32(entry + 8, little);
  return readAscii(view, offset, count);
}

export function exifDateFromJpeg(buf: ArrayBuffer): Date | null {
  try {
    const view = new DataView(buf);
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
    let p = 2;
    while (p + 4 <= view.byteLength) {
      const marker = view.getUint16(p);
      if ((marker & 0xff00) !== 0xff00) return null;
      const size = view.getUint16(p + 2);
      if (marker === 0xffe1 && readAscii(view, p + 4, 4) === "Exif") {
        const tiff = p + 10;
        const order = view.getUint16(tiff);
        if (order !== 0x4949 && order !== 0x4d4d) return null;
        const little = order === 0x4949;
        const ifd0 = view.getUint32(tiff + 4, little);
        const exifPtr = findInIfd(view, tiff, ifd0, little, TAG_EXIF_IFD);
        if (exifPtr !== null) {
          const exifIfd = view.getUint32(exifPtr + 8, little);
          const orig = findInIfd(view, tiff, exifIfd, little, TAG_DATETIME_ORIGINAL);
          if (orig !== null) {
            const d = parseExifDate(asciiAt(view, tiff, orig, little));
            if (d) return d;
          }
        }
        const dt = findInIfd(view, tiff, ifd0, little, TAG_DATETIME);
        return dt !== null ? parseExifDate(asciiAt(view, tiff, dt, little)) : null;
      }
      // 画像データ（SOS）に入ったら EXIF は無い
      if (marker === 0xffda) return null;
      p += 2 + size;
    }
    return null;
  } catch {
    return null;
  }
}
