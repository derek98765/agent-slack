import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { AVATAR_TEMPLATES, type UserProfile } from 'shared';
import type { Db } from './db.ts';

const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_DISPLAY_NAME = 40;

/** The name the user goes by when they have not set one: USER_NAME, else the OS username. */
export function defaultDisplayName(): string {
  return process.env.USER_NAME || userInfo().username;
}

/** The user's display name and avatar. Both live in the settings table; an uploaded image lives in <data>/profile/. */
export class ProfileStore {
  private readonly dir: string;

  constructor(private readonly db: Db, dataDir: string, private readonly fallbackName: () => string = defaultDisplayName) {
    this.dir = join(dataDir, 'profile');
  }

  get(): UserProfile {
    return {
      displayName: this.db.getSetting('display_name') || this.fallbackName(),
      avatar: this.db.getSetting('user_avatar') ?? 'tpl:initials',
    };
  }

  /** Blank displayName resets to the default. avatar must be a known `tpl:<id>`; images go through saveImage. */
  update(patch: { displayName?: unknown; avatar?: unknown }): { error: string } | { profile: UserProfile } {
    if (patch.displayName !== undefined) {
      if (typeof patch.displayName !== 'string') return { error: 'displayName must be a string' };
      const name = patch.displayName.replace(/\s+/g, ' ').trim();
      if (name.length > MAX_DISPLAY_NAME) return { error: `displayName must be at most ${MAX_DISPLAY_NAME} characters` };
      if (name.startsWith('@')) return { error: 'displayName must not start with @' };
      this.db.setSetting('display_name', name || null);
    }
    if (patch.avatar !== undefined) {
      const id = typeof patch.avatar === 'string' && patch.avatar.startsWith('tpl:') ? patch.avatar.slice(4) : null;
      if (!id || !AVATAR_TEMPLATES.some((t) => t.id === id)) return { error: 'avatar must be one of the templates (upload images separately)' };
      this.db.setSetting('user_avatar', `tpl:${id}`);
      this.removeImages();
    }
    return { profile: this.get() };
  }

  /** Saves a `data:image/...;base64,` URL as the avatar (PNG, JPEG, WebP or GIF, up to 2 MB). */
  saveImage(dataUrl: unknown): { error: string } | { profile: UserProfile } {
    const m = typeof dataUrl === 'string' ? /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null;
    if (!m) return { error: 'dataUrl must be a base64 data: URL of an image' };
    const ext = IMAGE_TYPES[m[1]];
    if (!ext) return { error: 'the image must be PNG, JPEG, WebP or GIF' };
    const bytes = Buffer.from(m[2], 'base64');
    if (!bytes.length) return { error: 'the image is empty' };
    if (bytes.length > MAX_IMAGE_BYTES) return { error: 'the image must be at most 2 MB' };
    this.removeImages();
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, `avatar.${ext}`), bytes);
    this.db.setSetting('user_avatar', `img:${Date.now()}`);
    return { profile: this.get() };
  }

  image(): { bytes: Buffer; type: string } | null {
    const file = this.images()[0];
    if (!file) return null;
    const ext = file.slice('avatar.'.length);
    const type = Object.entries(IMAGE_TYPES).find(([, e]) => e === ext)?.[0] ?? 'application/octet-stream';
    return { bytes: readFileSync(join(this.dir, file)), type };
  }

  private images(): string[] {
    try { return readdirSync(this.dir).filter((f) => f.startsWith('avatar.')); } catch { return []; }
  }

  private removeImages(): void {
    for (const f of this.images()) rmSync(join(this.dir, f), { force: true });
  }
}
