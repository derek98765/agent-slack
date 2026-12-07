import { Button } from './ui/Controls.tsx';
import { useState } from 'react';
import { dismissNotificationAsk, setNotifications, shouldAskForNotifications } from '../notify.ts';
import Icon from './Icon.tsx';

/** Asks once whether to turn on browser notifications. Either answer hides it for good; the switch lives in Account settings. */
export default function NotificationBanner() {
  const [show, setShow] = useState(shouldAskForNotifications);
  if (!show) return null;
  return (
    <div className="notify-banner self-center" role="region" aria-label="Notifications">
      <Icon name="bell" size={18} />
      <span className="min-w-0 mr-4">Get notified when an agent needs you: approvals, questions, @mentions and tasks to review.</span>
      <Button appearance="primary" compact onClick={() => { void setNotifications(true).finally(() => setShow(false)); }}>Turn on</Button>
      <Button compact onClick={() => { dismissNotificationAsk(); setShow(false); }}>Not now</Button>
    </div>
  );
}
