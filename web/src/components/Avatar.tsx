import ProviderLogo from './ProviderLogo.tsx';
import { AVATAR_TEMPLATES, engineFacts, type Agent, type UserProfile } from 'shared';
import Icon from './Icon.tsx';

/** Where an `img:<version>` avatar is served; the version changes on every upload so the browser refetches. */
export function avatarImageUrl(avatar: string): string | null {
  return avatar.startsWith('img:') ? `/api/profile/avatar?v=${encodeURIComponent(avatar.slice(4))}` : null;
}

/** Draws an avatar value: an uploaded image, a template (emoji on a color), or the initial of the name. */
export function AvatarFace({ avatar, name, size = 44, className = 'msg-avatar' }: { avatar: string; name: string; size?: number; className?: string }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.6) };
  const url = avatarImageUrl(avatar);
  if (url) return <img className={`${className} object-cover`} style={style} src={url} alt="" />;
  const tpl = AVATAR_TEMPLATES.find((t) => `tpl:${t.id}` === avatar) ?? AVATAR_TEMPLATES[0];
  if (tpl.emoji) return <div className={className} style={{ ...style, background: tpl.color }} aria-hidden>{tpl.emoji}</div>;
  return (
    <div className={className} style={{ ...style, background: tpl.color, color: 'var(--white)', fontWeight: 900, fontSize: Math.round(size * 0.5) }} aria-hidden>
      {(name.trim()[0] ?? '?').toUpperCase()}
    </div>
  );
}

export function UserAvatar({ profile, size }: { profile: UserProfile; size?: number }) {
  return <AvatarFace avatar={profile.avatar} name={profile.displayName} size={size} />;
}

/** Colors for agents without an avatar; white text reads on all of them. */
export const PLACEHOLDER_COLORS = ['#1264A3', '#2BAC76', '#E01E5A', '#7C3085', '#E8912D', '#0B8A8A', '#4A154B', '#3F6BD8', '#C2410C', '#5B6B7F'];

/** A stable color per agent id, so an agent keeps its color across reloads and renames. */
export function placeholderColor(id: string): string {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return PLACEHOLDER_COLORS[(h >>> 0) % PLACEHOLDER_COLORS.length];
}

type AgentFace = Pick<Agent, 'id' | 'name' | 'avatar' | 'updatedAt'> & Partial<Pick<Agent, 'engine'>>;

/** Where an agent's uploaded image is served; `updatedAt` changes on upload so the browser refetches. */
export function agentImageUrl(agent: AgentFace): string | null {
  return agent.avatar.startsWith('file:') ? `/api/agents/${agent.id}/avatar?v=${encodeURIComponent(agent.updatedAt)}` : null;
}

/** The emoji to put in places that can only show text (like <option>), or '' for image and placeholder avatars. */
export function avatarText(agent: Pick<Agent, 'avatar'>): string {
  return agent.avatar.startsWith('file:') ? '' : agent.avatar;
}

/** The model provider's mark, as a small badge on the avatar's bottom right (like Slack's external-organization badge). */
function ProviderBadge({ engine, size }: { engine: string; size: number }) {
  const box = Math.max(12, Math.round(size * 0.4));
  const f = engineFacts(engine);
  const title = f.id === 'minds' ? 'HelloMinds Mind' : `${f.label} (${f.provider})`;
  return (
    <span className="provider-badge" title={title} style={{ width: box, height: box }} aria-hidden>
      <ProviderLogo engine={engine} size={box} />
    </span>
  );
}

/** Every agent avatar: the uploaded image, the emoji, or the initial on the agent's color, with its provider's badge.
 *  Missing agent = a bot icon. */
export function AgentAvatar({ agent, size = 44, className = 'msg-avatar', preview }: {
  agent: AgentFace | undefined; size?: number; className?: string; preview?: string | null;
}) {
  const face = <AgentFaceOnly agent={agent} size={size} className={className} preview={preview} />;
  if (!agent?.engine || size < 20) return face;
  return <span className="avatar-wrap" style={{ width: size, height: size }}>{face}<ProviderBadge engine={agent.engine} size={size} /></span>;
}

function AgentFaceOnly({ agent, size, className, preview }: { agent: AgentFace | undefined; size: number; className: string; preview?: string | null }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.6) };
  if (!agent) return <div className={className} style={style} aria-hidden><Icon name="bot" size={Math.round(size * 0.6)} /></div>;
  const url = preview ?? agentImageUrl(agent);
  if (url) return <img className={`${className} object-cover`} style={style} src={url} alt="" />;
  if (agent.avatar) return <div className={className} style={style} aria-hidden>{agent.avatar}</div>;
  return (
    <div className={className} style={{ ...style, background: placeholderColor(agent.id), color: 'var(--white)', fontWeight: 900, fontSize: Math.round(size * 0.5) }} aria-hidden>
      {(agent.name.trim()[0] ?? '?').toUpperCase()}
    </div>
  );
}
