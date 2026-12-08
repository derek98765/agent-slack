import { Button, TextField, Card } from './ui/Controls.tsx';
import { Checkbox } from './ui/Checkbox.tsx';
import { useEffect, useRef, useState } from 'react';
import { AVATAR_TEMPLATES } from 'shared';
import { notificationState, setNotifications } from '../notify.ts';
import { useStore, type AccountSection } from '../store.ts';
import { currentTheme, setTheme, THEMES } from '../theme.ts';
import { toSquareDataUrl } from '../image.ts';
import { AvatarFace } from './Avatar.tsx';
import SettingsModal, { SettingsGroup } from './SettingsModal.tsx';
import UsageStats from './UsageStats.tsx';
import { useOnboarding } from '../onboarding.ts';
import { errText } from '../dialog.tsx';
import { api } from '../api.ts';
import FolderPicker from './FolderPicker.tsx';

const MAX_NAME = 40;

/** Your own settings, the same in every workspace: your profile, the theme, notifications, usage and tips. The avatar menu's Profile
 *  opens it on your profile. To add a section: its id in `AccountSection` (store.ts), a component, and a line below. */
export default function AccountSettingsModal({ initial }: { initial: AccountSection }) {
  const close = useStore((s) => s.closeAccount);
  const [section, setSection] = useState(initial);
  const [unsaved, setUnsaved] = useState(false);
  const [saving, setSaving] = useState(false);
  return (
    <SettingsModal<AccountSection> title="Account settings" section={section} onSection={setSection} onClose={close} busy={saving} sections={[
      { id: 'profile', label: 'Profile', icon: 'user', unsaved, content: <ProfileSection onUnsaved={setUnsaved} onSaving={setSaving} /> },
      { id: 'appearance', label: 'Appearance', icon: 'palette', content: <AppearanceSection /> },
      { id: 'notifications', label: 'Notifications', icon: 'bell', content: <NotificationsSection /> },
      { id: 'projects', label: 'Projects', icon: 'folder', content: <ProjectLocationSection /> },
      { id: 'usage', label: 'Usage', icon: 'chart', content: <UsageStats /> },
      { id: 'tips', label: 'Tips', icon: 'info', content: <TipsSection /> },
    ]} />
  );
}

type Spot = 'name' | 'photo';

/** Your name and photo, each saved by its own button. The only place to edit them. */
function ProfileSection({ onUnsaved, onSaving }: { onUnsaved: (v: boolean) => void; onSaving: (v: boolean) => void }) {
  const profile = useStore((s) => s.profile);
  const saveProfile = useStore((s) => s.saveProfile);
  // What was typed or picked; null follows the saved profile. A photo is `tpl:<id>`, or the data: URL of a new upload.
  const [typed, setTyped] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [saving, setSaving] = useState<Spot | null>(null);
  const [saved, setSaved] = useState<Spot | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Spot, string>>>({});
  const file = useRef<HTMLInputElement>(null);
  const uploadBtn = useRef<HTMLButtonElement>(null);

  const name = typed ?? profile.displayName;
  const newName = name.replace(/\s+/g, ' ').trim();
  const nameError = newName.startsWith('@') ? 'The name can’t start with @.' : null;
  const nameChanged = newName !== profile.displayName;
  const photo = picked ?? profile.avatar;
  const photoChanged = photo !== profile.avatar;
  const upload = photo.startsWith('data:') ? photo : null;
  const faceName = newName || profile.displayName;

  const unsaved = nameChanged || photoChanged;
  useEffect(() => onUnsaved(unsaved), [unsaved]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onSaving(saving !== null), [saving]); // eslint-disable-line react-hooks/exhaustive-deps

  const setError = (spot: Spot, message?: string) => setErrors((e) => ({ ...e, [spot]: message }));
  const pick = (value: string | null) => { setPicked(value); setSaved(null); setError('photo'); };
  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) { setError('photo', 'Pick an image file (PNG, JPEG, WebP or GIF).'); return; }
    try { pick(await toSquareDataUrl(f)); } catch { setError('photo', 'That image could not be read. Try a PNG or JPEG.'); }
  };
  const save = async (spot: Spot, action: () => Promise<void>) => {
    if (saving) return;
    setSaving(spot); setSaved(null); setError(spot);
    try { await action(); setSaved(spot); } catch (e) { setError(spot, errText(e)); } finally { setSaving(null); }
  };
  // Anything typed or picked while the save runs stays as a new unsaved edit.
  const saveName = () => save('name', async () => { await saveProfile({ displayName: newName }); setTyped((t) => (t === typed ? null : t)); });
  const savePhoto = () => save('photo', async () => { await saveProfile(upload ? {} : { avatar: photo }, upload); setPicked((p) => (p === picked ? null : p)); });

  return (
    <>
      <SettingsGroup label="Display name" error={nameError ?? errors.name}
        help="Shown on your messages and used when agents talk about you. Leave blank to use your Mac username.">
        <form className="settings-name" onSubmit={(e) => { e.preventDefault(); if (nameChanged && !nameError) void saveName(); }}>
          <TextField value={name} maxLength={MAX_NAME} onChange={(e) => { setTyped(e.target.value); setSaved(null); setError('name'); }}
            autoFocus aria-label="Display name" aria-invalid={!!nameError} />
          <Button appearance="primary" disabled={!nameChanged || !!nameError || !!saving}>{saving === 'name' ? 'Saving…' : 'Save name'}</Button>
          <span className="text-xs text-ink-muted" role="status">{saved === 'name' ? 'Saved' : ''}</span>
        </form>
      </SettingsGroup>
      <SettingsGroup label="Profile photo" help="Upload a photo, cropped to a square, or pick an avatar." error={errors.photo}>
        <div className="flex items-start gap-6">
          {upload
            ? <img src={upload} alt="" className="object-cover rounded-md shrink-0 size-40" />
            : <AvatarFace avatar={photo} name={faceName} size={144} />}
          <div className="min-w-0">
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { void pickFile(e.target.files?.[0]); e.target.value = ''; }} />
            <div className="flex gap-2">
              <Button ref={uploadBtn} type="button" onClick={() => file.current?.click()}>Upload photo</Button>
              {(profile.avatar.startsWith('img:') || upload) && <Button type="button" onClick={() => { pick('tpl:initials'); uploadBtn.current?.focus(); }}>Remove photo</Button>}
            </div>
            <div className="grid grid-cols-8 gap-2 mt-4 w-fit" role="radiogroup" aria-label="Avatar">
              {AVATAR_TEMPLATES.map((t) => {
                const value = `tpl:${t.id}`, label = t.id === 'initials' ? 'Your initial' : t.id;
                return (
                  <Button appearance="plain" key={t.id} type="button" role="radio" aria-checked={photo === value} data-tip={label} aria-label={label}
                    className={`avatar-choice ${photo === value ? 'picked' : ''}`} onClick={() => pick(value)}>
                    <AvatarFace avatar={value} name={faceName} size={36} />
                  </Button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 mt-5">
          <Button appearance="primary" type="button" disabled={!photoChanged || !!saving} onClick={() => void savePhoto()}>{saving === 'photo' ? 'Saving…' : 'Save photo'}</Button>
          {photoChanged && !saving && <Button type="button" onClick={() => { pick(null); uploadBtn.current?.focus(); }}>Cancel</Button>}
          <span className="text-xs text-ink-muted" role="status">{saved === 'photo' ? 'Saved' : ''}</span>
        </div>
      </SettingsGroup>
    </>
  );
}

/** The theme, applied as soon as it's picked. Native radios, so the arrow keys move between the cards. */
function AppearanceSection() {
  const [theme, pick] = useState(currentTheme);
  return (
    <SettingsGroup label="Theme" help="Applies right away. Saved in this browser.">
      <div className="theme-cards" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => (
          <Card as="label" pickable key={t.id} className="theme-card" data-picked={theme === t.id}>
            <input type="radio" name="theme" className="sr-only" checked={theme === t.id} onChange={() => { setTheme(t.id); pick(t.id); }} />
            <span className="theme-preview" data-theme={t.id} aria-hidden>
              <span className="theme-preview-side"><i /><i className="picked" /><i /><i /></span>
              <span className="theme-preview-chat"><i className="name" /><i /><i className="short" /><i className="send" /></span>
            </span>
            <span className="theme-name">{t.name}{t.id === 'slack' && <small>Default</small>}</span>
          </Card>
        ))}
      </div>
    </SettingsGroup>
  );
}

function NotificationsSection() {
  const [notify, setNotify] = useState(notificationState);
  return (
    <SettingsGroup label="Notifications" help="Shown only while the tab is in the background. Clicking one opens the item. Saved in this browser.">
      <label className="flex items-start gap-2 text-sm max-w-[576px]">
        <Checkbox className="mt-1" checked={notify === 'on'} disabled={notify === 'unsupported' || notify === 'blocked'}
          onChange={(e) => { void setNotifications(e.target.checked).then(setNotify); }} />
        <span>Notify me when an agent needs me: approval requests, Manager questions, @mentions and tasks ready for review.
          {(notify === 'blocked' || notify === 'unsupported') && (
            <span className="block mt-1 text-ui text-ink-muted">
              {notify === 'blocked' ? 'This browser blocks notifications for this site. Allow them in the browser’s site settings, then come back here.'
                : 'This browser can’t show notifications.'}
            </span>
          )}
        </span>
      </label>
    </SettingsGroup>
  );
}

function ProjectLocationSection() {
  const [location, setLocation] = useState<{ path: string; defaultPath: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api.projectLocation().then((value) => { if (active) setLocation(value); }, (e: unknown) => { if (active) setError(errText(e)); });
    return () => { active = false; };
  }, []);

  const save = async (path: string | null) => {
    setSaving(true);
    setError(null);
    try { setLocation(await api.setProjectLocation(path)); }
    catch (e) { setError(errText(e)); }
    finally { setSaving(false); }
  };

  return (
    <SettingsGroup label="Default project location" help="New projects are saved here on this device unless you choose a different folder for a project." error={error}>
      {location ? <fieldset disabled={saving} className="grid gap-3">
        <FolderPicker value={location.path} info={null} onChange={(path) => void save(path)} prompt="Choose the default folder for new projects" />
        {location.path !== location.defaultPath && <Button type="button" className="justify-self-start" onClick={() => void save(null)}>Reset to ~/Projects</Button>}
      </fieldset> : !error && <p role="status" className="text-ui text-ink-muted">Loading project location…</p>}
    </SettingsGroup>
  );
}

function TipsSection() {
  const tipsSeen = useOnboarding((s) => s.tipsSeen?.length ?? 0);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const showAgain = () => {
    setError(null);
    useOnboarding.getState().showTipsAgain().then(() => setNote('They will show again.'), (e: unknown) => setError(errText(e)));
  };
  return (
    <SettingsGroup label="Tips" error={error}
      help="Short tips show once, above the message box: in your first channel, your first DM with an agent, and your first approval request.">
      <div className="flex items-center gap-3">
        <Button type="button" disabled={!tipsSeen} onClick={showAgain}>Show tips again</Button>
        <span className="text-xs text-ink-muted" role="status">{tipsSeen ? '' : note || 'No tips have shown yet.'}</span>
      </div>
    </SettingsGroup>
  );
}
