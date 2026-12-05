import { Button } from './ui/Controls.tsx';
import { useState } from 'react';
import { dismissNotificationAsk, setNotifications, shouldAskForNotifications } from '../notify.ts';
import Icon from './Icon.tsx';

/** Asks once whether to turn on browser notifications. Either answer hides it for good; the switch lives in Account settings. */
export default function NotificationBanner() {
  const [show, setShow] = useState(shouldAskForNotifications);
  if (!show) return null;
  return (
    <div className="notify-banner" role="region" aria-label="Notifications">
      <Icon name="bell" size={18} />
      <span className="min-w-0">Get a notification when an agent needs you: approvals, Chief of Staff questions, @mentions and tasks ready for review. Only while this tab is in the background.</span>
      <Button appearance="primary" compact onClick={() => { void setNotifications(true).finally(() => setShow(false)); }}>Turn on</Button>
      <Button compact onClick={() => { dismissNotificationAsk(); setShow(false); }}>Not now</Button>
    </div>
  );
}
