import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
/** The only file names an uploaded image may have (a random id and an image extension). */
export const UPLOAD_FILE = /^[0-9a-f-]{36}\.(png|jpg|webp|gif)$/;
/** The only file names an avatar image may have, so a hand-edited value can never point outside its folder. */
export const AVATAR_FILE = /^avatar\.(png|jpg|webp|gif)$/;

/** The content type for an image file name, or null when it is not a PNG, JPEG, WebP or GIF. */
export function imageTypeOf(file: string): string | null {
  const ext = file.slice(file.lastIndexOf('.') + 1).toLowerCase().replace('jpeg', 'jpg');
  return Object.entries(IMAGE_TYPES).find(([, e]) => e === ext)?.[0] ?? null;
}

/** Decodes a `data:image/...;base64,` URL (PNG, JPEG, WebP or GIF, up to 2 MB, or `maxBytes`). */
export function decodeImage(dataUrl: unknown, maxBytes = MAX_IMAGE_BYTES): { error: string } | { bytes: Buffer; ext: string } {
  const m = typeof dataUrl === 'string' ? /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null;
  if (!m) return { error: 'dataUrl must be a base64 data: URL of an image' };
  const ext = IMAGE_TYPES[m[1]];
  if (!ext) return { error: 'the image must be PNG, JPEG, WebP or GIF' };
  const bytes = Buffer.from(m[2], 'base64');
  if (!bytes.length) return { error: 'the image is empty' };
  if (bytes.length > maxBytes) return { error: `the image must be at most ${maxBytes / 1024 / 1024} MB` };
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

/** Saves an image pasted into a message (up to 10 MB) under `dir` and returns its absolute path. */
export function saveUpload(dir: string, dataUrl: unknown): { error: string } | { path: string } {
  const img = decodeImage(dataUrl, MAX_UPLOAD_BYTES);
  if ('error' in img) return img;
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${randomUUID()}.${img.ext}`);
  writeFileSync(path, img.bytes);
  return { path };
}

/** Saves an image a tool returned (base64, e.g. a browser screenshot) under `dir`. Null for a type we don't keep. */
export function saveToolImage(dir: string, base64: string, mediaType: string): string | null {
  const ext = IMAGE_TYPES[mediaType];
  if (!ext || !base64) return null;
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${randomUUID()}.${ext}`);
  writeFileSync(path, Buffer.from(base64, 'base64'));
  return path;
}

export function readUpload(dir: string, name: string): { bytes: Buffer; type: string } | null {
  if (!UPLOAD_FILE.test(name)) return null;
  try {
    const ext = name.slice(name.lastIndexOf('.') + 1);
    const type = Object.entries(IMAGE_TYPES).find(([, e]) => e === ext)?.[0] ?? 'application/octet-stream';
    return { bytes: readFileSync(join(dir, name)), type };
  } catch { return null; }
}
