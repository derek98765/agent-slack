import { useEffect, useRef, useState } from 'react';
import { AVATAR_TEMPLATES } from 'shared';
import { useStore } from '../store.ts';
import { AvatarFace } from './Avatar.tsx';

const MAX_NAME = 40;
const SIZE = 256;

/** Center-crops the picked image to a square and scales it to 256px, so uploads stay small whatever the source. */
async function toSquareDataUrl(file: File): Promise<string> {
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

export default function ProfileModal() {
  const { profile, saveProfile, closePanel } = useStore();
  const [name, setName] = useState(profile.displayName);
  const [avatar, setAvatar] = useState(profile.avatar); // tpl:<id>, the current img:<v>, or 'upload' for a new pick
  const [upload, setUpload] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closePanel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [closePanel]);

  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) { setError('Pick an image file (PNG, JPEG, WebP or GIF).'); return; }
    try { setUpload(await toSquareDataUrl(f)); setAvatar('upload'); setError(null); }
    catch { setError('That image could not be read. Try a PNG or JPEG.'); }
  };

  const trimmed = name.replace(/\s+/g, ' ').trim();
  const nameError = trimmed.startsWith('@') ? 'The name can’t start with @.' : null;
  const changed = trimmed !== profile.displayName || avatar !== profile.avatar;
  const save = async () => {
    setSaving(true); setError(null);
    try {
      await saveProfile(
        { displayName: trimmed, ...(avatar.startsWith('tpl:') ? { avatar } : {}) },
        avatar === 'upload' ? upload : null,
      );
      closePanel();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  const preview = avatar === 'upload' && upload ? upload : null;
  const hasImage = profile.avatar.startsWith('img:') || upload;

  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-30" onClick={closePanel}>
      <div role="dialog" aria-modal aria-labelledby="profile-title" className="bg-white rounded-xl shadow-2xl w-[520px] max-w-[calc(100vw-32px)] max-h-[90vh] overflow-y-auto p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <h2 id="profile-title" className="font-black text-[22px]">Your profile</h2>

        <div className="flex items-center gap-4">
          {preview
            ? <img src={preview} alt="" className="msg-avatar object-cover" style={{ width: 72, height: 72 }} />
            : <AvatarFace avatar={avatar} name={trimmed || profile.displayName} size={72} />}
          <label className="block text-[13px] font-black flex-1">Display name
            <input className="field mt-1" value={name} maxLength={MAX_NAME} onChange={(e) => setName(e.target.value)} autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter' && changed && !nameError && !saving) void save(); }} />
            <span className="block font-normal mt-1" style={{ color: nameError ? '#E01E5A' : 'var(--ink-muted)' }}>
              {nameError ?? 'Shown on your messages and used when agents talk about you. Leave blank to use your Mac username.'}
            </span>
          </label>
        </div>

        <div>
          <div className="text-[13px] font-black mb-2">Avatar</div>
          <div className="grid grid-cols-8 gap-2" role="radiogroup" aria-label="Avatar">
            {AVATAR_TEMPLATES.map((t) => {
              const value = `tpl:${t.id}`;
              return (
                <button key={t.id} type="button" role="radio" aria-checked={avatar === value} title={t.id === 'initials' ? 'Your initial' : t.id}
                  className={`avatar-choice ${avatar === value ? 'picked' : ''}`} onClick={() => setAvatar(value)}>
                  <AvatarFace avatar={value} name={trimmed || profile.displayName} size={40} />
                </button>
              );
            })}
            {hasImage && (
              <button type="button" role="radio" aria-checked={avatar === 'upload' || avatar.startsWith('img:')} title="Your image"
                className={`avatar-choice ${avatar === 'upload' || avatar.startsWith('img:') ? 'picked' : ''}`}
                onClick={() => setAvatar(upload ? 'upload' : profile.avatar)}>
                {upload ? <img src={upload} alt="" className="msg-avatar object-cover" style={{ width: 40, height: 40 }} /> : <AvatarFace avatar={profile.avatar} name="" size={40} />}
              </button>
            )}
          </div>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="btn mt-3" onClick={() => file.current?.click()}>Upload image…</button>
          <span className="text-[12px] ml-2" style={{ color: 'var(--ink-muted)' }}>Cropped to a square.</span>
        </div>

        {error && <div className="text-[13px]" style={{ color: '#E01E5A' }}>{error}</div>}
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={closePanel}>Cancel</button>
          <button className="btn primary" disabled={!changed || !!nameError || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}
