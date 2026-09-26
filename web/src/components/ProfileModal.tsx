import { useEffect, useRef, useState } from 'react';
import { AVATAR_TEMPLATES } from 'shared';
import { notificationState, setNotifications } from '../notify.ts';
import { useStore } from '../store.ts';
import { toSquareDataUrl } from '../image.ts';
import { AvatarFace } from './Avatar.tsx';
import Icon from './Icon.tsx';
import { useOnboarding } from '../onboarding.ts';

const MAX_NAME = 40;

export default function ProfileModal() {
  const { profile, saveProfile, closePanel } = useStore();
  const [name, setName] = useState(profile.displayName);
  const [avatar, setAvatar] = useState(profile.avatar); // tpl:<id>, the current img:<v>, or 'upload' for a new pick
  const [upload, setUpload] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [notify, setNotify] = useState(notificationState);
  const tipsSeen = useOnboarding((s) => s.tipsSeen?.length ?? 0);
  const [tipsNote, setTipsNote] = useState('');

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

  const big = 240;
  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-30">
      <div role="dialog" aria-modal aria-labelledby="profile-title" className="bg-white rounded-xl shadow-2xl w-[680px] max-w-[calc(100vw-32px)] max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center px-6 pt-5 pb-2 shrink-0">
          <h2 id="profile-title" className="font-black text-[23px] flex-1">Edit your profile</h2>
          <button className="icon-btn" onClick={closePanel} aria-label="Close" title="Close"><Icon name="x" size={16} /></button>
        </div>

        <div className="overflow-y-auto px-6 pb-4 flex-1 min-h-0">
          <div className="flex gap-6 items-start">
            <div className="flex-1 min-w-0">
              <label className="block text-[16px] font-black">Display name
                <input className="field mt-1 font-normal" value={name} maxLength={MAX_NAME} onChange={(e) => setName(e.target.value)} autoFocus
                  onKeyDown={(e) => { if (e.key === 'Enter' && changed && !nameError && !saving) void save(); }} />
                <span className="block text-[14px] font-normal mt-1" style={{ color: nameError ? '#E01E5A' : 'var(--ink-muted)' }}>
                  {nameError ?? 'Shown on your messages and used when agents talk about you. Leave blank to use your Mac username.'}
                </span>
              </label>

              <div className="mt-5">
                <div className="text-[16px] font-black mb-2">Or pick an avatar</div>
                <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label="Avatar">
                  {AVATAR_TEMPLATES.map((t) => {
                    const value = `tpl:${t.id}`;
                    return (
                      <button key={t.id} type="button" role="radio" aria-checked={avatar === value} title={t.id === 'initials' ? 'Your initial' : t.id}
                        aria-label={t.id === 'initials' ? 'Your initial' : t.id} className={`avatar-choice ${avatar === value ? 'picked' : ''}`} onClick={() => setAvatar(value)}>
                        <AvatarFace avatar={value} name={trimmed || profile.displayName} size={40} />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="shrink-0" style={{ width: big }}>
              <div className="text-[16px] font-black mb-1">Profile photo</div>
              {preview
                ? <img src={preview} alt="" className="object-cover rounded-lg" style={{ width: big, height: big }} />
                : <AvatarFace avatar={avatar} name={trimmed || profile.displayName} size={big} />}
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" className="btn w-full mt-3" onClick={() => file.current?.click()}>Upload Photo</button>
              {hasImage && (
                <button type="button" className="block mx-auto mt-3 text-[15px]" style={{ color: 'var(--accent)' }}
                  onClick={() => { setUpload(null); setAvatar('tpl:initials'); }}>Remove Photo</button>
              )}
              <div className="text-[13px] mt-2 text-center" style={{ color: 'var(--ink-muted)' }}>Cropped to a square.</div>
            </div>
          </div>
          <div className="mt-6 pt-4" style={{ borderTop: '1px solid var(--line)' }}>
            <div className="text-[16px] font-black mb-1">Notifications</div>
            <label className="flex items-start gap-2 text-[15px]">
              <input type="checkbox" className="mt-1" checked={notify === 'on'} disabled={notify === 'unsupported' || notify === 'blocked'}
                onChange={(e) => { void setNotifications(e.target.checked).then(setNotify); }} />
              <span>Notify me when an agent needs me: approval requests, PM questions, @mentions and tasks ready for review.
                <span className="block text-[14px]" style={{ color: 'var(--ink-muted)' }}>
                  {notify === 'blocked' ? 'This browser blocks notifications for this site. Allow them in the browser’s site settings, then come back here.'
                    : notify === 'unsupported' ? 'This browser can’t show notifications.'
                    : 'Only while the tab is in the background. Saved in this browser right away; clicking a notification opens the item.'}
                </span>
              </span>
            </label>
          </div>
          <div className="mt-6 pt-4" style={{ borderTop: '1px solid var(--line)' }}>
            <div className="text-[16px] font-black mb-1">Tips</div>
            <div className="flex items-center gap-3 text-[15px]">
              <span className="flex-1">Short tips show once, above the message box: in your first channel, your first DM with an agent, and your first approval request.</span>
              <button type="button" className="btn small shrink-0" disabled={!tipsSeen}
                onClick={() => useOnboarding.getState().showTipsAgain().then(() => setTipsNote('They will show again.'), (e: unknown) => setTipsNote(e instanceof Error ? e.message : String(e)))}>Show tips again</button>
            </div>
            {tipsNote && <div className="text-[14px] mt-1" style={{ color: 'var(--ink-muted)' }} role="status">{tipsNote}</div>}
          </div>
          {error && <div className="text-[14px] mt-3" style={{ color: '#E01E5A' }}>{error}</div>}
        </div>

        <div className="flex justify-end gap-2 px-6 py-4 border-t shrink-0" style={{ borderColor: 'var(--line)' }}>
          <button className="btn" onClick={closePanel}>Cancel</button>
          <button className="btn primary" disabled={!changed || !!nameError || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save Changes'}</button>
        </div>
      </div>
    </div>
  );
}
