import { IconButton } from './ui/Controls.tsx';
import { useEffect } from 'react';
import { isProjectPlanningChannel, type ConversationWithMembers } from 'shared';
import { TIP_TEXT, tipFor, useOnboarding } from '../onboarding.ts';
import Icon from './Icon.tsx';

/** A one-time tip above the message box: shown once per kind (a first channel, a first DM with an agent, a first
 *  approval card), closed with ×. "Show tips again" in Account settings brings them back. */
export default function TipCard({ conv, hasApproval, folder }: { conv: ConversationWithMembers; hasApproval: boolean; folder: string | null }) {
  const seen = useOnboarding((s) => s.tipsSeen);
  const open = useOnboarding((s) => s.tipOpen);
  const kind = tipFor({ conv, hasApproval, seen, open });
  // The DM tip names the folder: wait until it's known.
  const ready = kind !== 'dm' || !!folder;
  useEffect(() => { if (kind && ready) useOnboarding.getState().showTip(kind, conv.id); }, [kind, ready, conv.id]);
  if (!kind || !ready) return null;
  const text = kind === 'channel' && isProjectPlanningChannel(conv)
    ? 'Tell the Manager what you want to build. It can suggest a team and open a separate work channel when the scope is clear.'
    : TIP_TEXT[kind].replace('{folder}', folder ?? '');
  return (
    <div className="hint-box tip-card" role="note" aria-label="Tip">
      <span className="tip-badge">Tip</span>
      <p className="min-w-0 flex-1">{kind === 'dm' ? <>This agent works in <code>{folder}</code>. It asks before running risky commands.</> : text}</p>
      <IconButton className="shrink-0" onClick={() => useOnboarding.getState().closeTip(kind)} aria-label="Close tip" data-tip="Close"><Icon name="x" size={13} /></IconButton>
    </div>
  );
}

/** A one-time hint triggered by a feature instead of a conversation's kind. */
export function ContextTip({ kind, ready, scope }: { kind: 'tasks' | 'skills' | 'memory'; ready: boolean; scope: string }) {
  const seen = useOnboarding((s) => s.tipsSeen);
  const opened = useOnboarding((s) => s.tipOpen[kind] === scope);
  const show = ready && (opened || (seen !== null && !seen.includes(kind)));
  useEffect(() => { if (show) useOnboarding.getState().showTip(kind, scope); }, [kind, scope, show]);
  return show ? <div className="hint-box tip-card" role="note" aria-label="Tip">
    <span className="tip-badge">Tip</span>
    <p className="min-w-0 flex-1">{TIP_TEXT[kind]}</p>
    <IconButton className="shrink-0" onClick={() => useOnboarding.getState().closeTip(kind)} aria-label="Close tip" data-tip="Close"><Icon name="x" size={13} /></IconButton>
  </div> : null;
}
