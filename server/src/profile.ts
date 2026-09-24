import { mkdirSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { AVATAR_TEMPLATES, type UserProfile } from 'shared';
import type { Db } from './db.ts';
import { avatarFiles, decodeImage, readAvatarFile, removeAvatarFiles, writeAvatarFile } from './images.ts';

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
      removeAvatarFiles(this.dir);
    }
    return { profile: this.get() };
  }

  /** Saves a `data:image/...;base64,` URL as the avatar (PNG, JPEG, WebP or GIF, up to 2 MB). */
  saveImage(dataUrl: unknown): { error: string } | { profile: UserProfile } {
    const img = decodeImage(dataUrl);
    if ('error' in img) return img;
    mkdirSync(this.dir, { recursive: true });
    writeAvatarFile(this.dir, img);
    this.db.setSetting('user_avatar', `img:${Date.now()}`);
    return { profile: this.get() };
  }

  image(): { bytes: Buffer; type: string } | null {
    const file = avatarFiles(this.dir)[0];
    return file ? readAvatarFile(this.dir, file) : null;
  }
}
