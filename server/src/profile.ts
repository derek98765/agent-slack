import { mkdirSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { AVATAR_TEMPLATES, type UserProfile } from 'shared';
import type { Db } from './db.ts';
import { avatarFiles, decodeAvatar, readAvatarFile, removeAvatarFiles, writeAvatarFile } from './images.ts';

export const MAX_DISPLAY_NAME = 40;

/** The name the user goes by when they have not set one: USER_NAME, else the OS username. */
export function defaultDisplayName(): string {
  return process.env.USER_NAME || userInfo().username;
}

/** The user's display name and avatar. Both live in the settings table; an uploaded image lives in <data>/profile/.
 *  The two settings are kept in memory (read by load(), updated by every change here) so get() is instant: the turn
 *  code asks for the user's name on every prompt. */
export class ProfileStore {
  private readonly dir: string;
  private displayName: string | null = null;
  private avatar: string | null = null;

  constructor(private readonly db: Db, dataDir: string, private readonly fallbackName: () => string = defaultDisplayName) {
    this.dir = join(dataDir, 'profile');
  }

  /** Reads the settings. Call once before using the store. */
  async load(): Promise<this> {
    this.displayName = await this.db.getSetting('display_name');
    this.avatar = await this.db.getSetting('user_avatar');
    return this;
  }

  get(): UserProfile {
    return { displayName: this.displayName || this.fallbackName(), avatar: this.avatar ?? 'tpl:initials' };
  }

  private async set(key: 'display_name' | 'user_avatar', value: string | null): Promise<void> {
    await this.db.setSetting(key, value);
    if (key === 'display_name') this.displayName = value;
    else this.avatar = value;
  }

  /** Blank displayName resets to the default. avatar must be a known `tpl:<id>`; images go through saveImage. */
  async update(patch: { displayName?: unknown; avatar?: unknown }): Promise<{ error: string } | { profile: UserProfile }> {
    if (patch.displayName !== undefined) {
      if (typeof patch.displayName !== 'string') return { error: 'displayName must be a string' };
      const name = patch.displayName.replace(/\s+/g, ' ').trim();
      if (name.length > MAX_DISPLAY_NAME) return { error: `displayName must be at most ${MAX_DISPLAY_NAME} characters` };
      if (name.startsWith('@')) return { error: 'displayName must not start with @' };
      await this.set('display_name', name || null);
    }
    if (patch.avatar !== undefined) {
      const id = typeof patch.avatar === 'string' && patch.avatar.startsWith('tpl:') ? patch.avatar.slice(4) : null;
      if (!id || !AVATAR_TEMPLATES.some((t) => t.id === id)) return { error: 'avatar must be one of the templates (upload images separately)' };
      await this.set('user_avatar', `tpl:${id}`);
      removeAvatarFiles(this.dir);
    }
    return { profile: this.get() };
  }

  /** Saves a `data:image/...;base64,` URL (PNG, JPEG, WebP or GIF, up to 2 MB) as the avatar, a square WebP. */
  async saveImage(dataUrl: unknown): Promise<{ error: string } | { profile: UserProfile }> {
    const img = await decodeAvatar(dataUrl);
    if ('error' in img) return img;
    mkdirSync(this.dir, { recursive: true });
    writeAvatarFile(this.dir, img);
    await this.set('user_avatar', `img:${Date.now()}`);
    return { profile: this.get() };
  }

  image(): { bytes: Buffer; type: string } | null {
    const file = avatarFiles(this.dir)[0];
    return file ? readAvatarFile(this.dir, file) : null;
  }
}
