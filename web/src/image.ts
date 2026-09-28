const SIZE = 256;

/** The server's cap for an avatar image (images.ts MAX_IMAGE_BYTES), less the data: URL's base64 growth. */
const MAX_GIF_BYTES = 1.5 * 1024 * 1024;

/** Center-crops the picked image to a square and scales it to 256px, so uploads stay small whatever the source
 *  (the server saves it as WebP).
 *  A GIF small enough to upload as it is keeps its animation (avatars show it cropped to a square with object-fit). */
export async function toSquareDataUrl(file: File): Promise<string> {
  if (file.type === 'image/gif' && file.size <= MAX_GIF_BYTES) {
    return readDataUrl(file);
  }
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close();
  return canvas.toDataURL('image/png');
}

/** A chat image's longest side (server/src/images.ts UPLOAD_MAX_SIDE). */
const MAX_SIDE = 2048;

const readDataUrl = (file: Blob) => new Promise<string>((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result));
  r.onerror = () => fail(r.error ?? new Error('could not read the file'));
  r.readAsDataURL(file);
});

/** Reads an image attached to a message. One larger than 2048px is scaled down here (as lossless PNG), so a big photo
 *  stays under the upload limit; the server turns every image into WebP. A GIF is sent as it is, to keep animation. */
export async function toMessageDataUrl(file: File): Promise<string> {
  if (file.type === 'image/gif') return readDataUrl(file);
  const bitmap = await createImageBitmap(file);
  const scale = MAX_SIDE / Math.max(bitmap.width, bitmap.height);
  if (scale >= 1) { bitmap.close(); return readDataUrl(file); }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/png');
}
