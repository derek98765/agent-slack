import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** The only file names an avatar image may have, so a hand-edited value can never point outside its folder. */
export const AVATAR_FILE = /^avatar\.(png|jpg|webp|gif)$/;

/** Decodes a `data:image/...;base64,` URL (PNG, JPEG, WebP or GIF, up to 2 MB). */
export function decodeImage(dataUrl: unknown): { error: string } | { bytes: Buffer; ext: string } {
  const m = typeof dataUrl === 'string' ? /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null;
  if (!m) return { error: 'dataUrl must be a base64 data: URL of an image' };
  const ext = IMAGE_TYPES[m[1]];
  if (!ext) return { error: 'the image must be PNG, JPEG, WebP or GIF' };
  const bytes = Buffer.from(m[2], 'base64');
  if (!bytes.length) return { error: 'the image is empty' };
  if (bytes.length > MAX_IMAGE_BYTES) return { error: 'the image must be at most 2 MB' };
  return { bytes, ext };
}

export function avatarFiles(dir: string): string[] {
  try { return readdirSync(dir).filter((f) => AVATAR_FILE.test(f)); } catch { return []; }
}

export function removeAvatarFiles(dir: string): void {
  for (const f of avatarFiles(dir)) rmSync(join(dir, f), { force: true });
}

/** Replaces any avatar.* in `dir` with the new image. Returns the file name. */
export function writeAvatarFile(dir: string, img: { bytes: Buffer; ext: string }): string {
  removeAvatarFiles(dir);
  const name = `avatar.${img.ext}`;
  writeFileSync(join(dir, name), img.bytes);
  return name;
}

export function readAvatarFile(dir: string, name: string): { bytes: Buffer; type: string } | null {
  if (!AVATAR_FILE.test(name)) return null;
  try {
    const ext = name.slice('avatar.'.length);
    const type = Object.entries(IMAGE_TYPES).find(([, e]) => e === ext)?.[0] ?? 'application/octet-stream';
    return { bytes: readFileSync(join(dir, name)), type };
  } catch { return null; }
}
