import { AVATAR_TEMPLATES, type UserProfile } from 'shared';

/** Where an `img:<version>` avatar is served; the version changes on every upload so the browser refetches. */
export function avatarImageUrl(avatar: string): string | null {
  return avatar.startsWith('img:') ? `/api/profile/avatar?v=${encodeURIComponent(avatar.slice(4))}` : null;
}

/** Draws an avatar value: an uploaded image, a template (emoji on a color), or the initial of the name. */
export function AvatarFace({ avatar, name, size = 36, className = 'msg-avatar' }: { avatar: string; name: string; size?: number; className?: string }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.6) };
  const url = avatarImageUrl(avatar);
  if (url) return <img className={`${className} object-cover`} style={style} src={url} alt="" />;
  const tpl = AVATAR_TEMPLATES.find((t) => `tpl:${t.id}` === avatar) ?? AVATAR_TEMPLATES[0];
  if (tpl.emoji) return <div className={className} style={{ ...style, background: tpl.color }} aria-hidden>{tpl.emoji}</div>;
  return (
    <div className={className} style={{ ...style, background: tpl.color, color: '#fff', fontWeight: 900, fontSize: Math.round(size * 0.5) }} aria-hidden>
      {(name.trim()[0] ?? '?').toUpperCase()}
    </div>
  );
}

export function UserAvatar({ profile, size }: { profile: UserProfile; size?: number }) {
  return <AvatarFace avatar={profile.avatar} name={profile.displayName} size={size} />;
}
