// src/utils/apkFromZip.ts
// Client review — the build workflow's download is a .zip (the APK and its
// checksum). On a phone it cannot easily be opened, so Settings → Calls App
// takes the .zip as it is and the APK inside is taken out here, in the
// browser (no extra package: the zip's central directory is read by hand and
// a deflated entry is opened with the browser's DecompressionStream).

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

export class ApkZipError extends Error {}

/** The .apk file inside a workflow .zip. Throws ApkZipError with a message for the user. */
export async function apkFromZip(zip: File): Promise<File> {
  const buf = await zip.arrayBuffer();
  const v = new DataView(buf);
  const len = buf.byteLength;
  if (len < 22 || v.getUint32(0, true) !== LOCAL) throw new ApkZipError('This is not a zip file.');

  // End of central directory: the last 22 bytes, plus up to 64 KB of comment.
  let eocd = -1;
  for (let i = len - 22; i >= Math.max(0, len - 22 - 0xffff); i--) {
    if (v.getUint32(i, true) === EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new ApkZipError('This zip file is damaged. Download it again.');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  if (p === 0xffffffff) throw new ApkZipError('This zip is too large to open here. Open it on a computer and choose the .apk inside.');

  const decoder = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= len; n++) {
    if (v.getUint32(p, true) !== CENTRAL) break;
    const method = v.getUint16(p + 10, true);
    const compSize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const localAt = v.getUint32(p + 42, true);
    const name = decoder.decode(new Uint8Array(buf, p + 46, nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    const base = name.split('/').pop() ?? '';
    if (!/\.apk$/i.test(base) || name.startsWith('__MACOSX')) continue;
    if (v.getUint32(localAt, true) !== LOCAL) throw new ApkZipError('This zip file is damaged. Download it again.');
    const start = localAt + 30 + v.getUint16(localAt + 26, true) + v.getUint16(localAt + 28, true);
    const data = new Blob([new Uint8Array(buf, start, compSize)]);

    let apk: Blob;
    if (method === 0) apk = data;
    else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new ApkZipError('This browser cannot open the zip. Open it on the phone or a computer and choose the .apk inside.');
      }
      try {
        apk = await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat))).blob();
      } catch {
        throw new ApkZipError('This browser cannot open the zip. Open it on the phone or a computer and choose the .apk inside.');
      }
    } else throw new ApkZipError('This zip cannot be opened here. Open it and choose the .apk inside.');
    return new File([apk], base, { type: 'application/vnd.android.package-archive' });
  }
  throw new ApkZipError('There is no .apk file in this zip.');
}
