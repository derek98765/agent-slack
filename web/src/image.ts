const SIZE = 256;

/** The server's cap for an avatar image (images.ts MAX_IMAGE_BYTES), less the data: URL's base64 growth. */
const MAX_GIF_BYTES = 1.5 * 1024 * 1024;

/** Center-crops the picked image to a square and scales it to 256px, so uploads stay small whatever the source.
 *  A GIF small enough to upload as it is keeps its animation (avatars show it cropped to a square with object-fit). */
export async function toSquareDataUrl(file: File): Promise<string> {
  if (file.type === 'image/gif' && file.size <= MAX_GIF_BYTES) {
    return new Promise((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = () => fail(r.error ?? new Error('could not read the file'));
      r.readAsDataURL(file);
    });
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
