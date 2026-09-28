import { useEffect, useState } from 'react';
import ActivityPage from './components/ActivityPage.tsx';
import AddWorkspaceModal from './components/AddWorkspaceModal.tsx';
import AgentPage from './components/AgentPage.tsx';
import AgentsPage from './components/AgentsPage.tsx';
import DetailsModal from './components/DetailsModal.tsx';
import MembersModal from './components/MembersModal.tsx';
import MessagePane from './components/MessagePane.tsx';
import NewAgentPage from './components/NewAgentPage.tsx';
import EditAgentPage from './components/EditAgentPage.tsx';
import NewChannelModal from './components/NewChannelModal.tsx';
import Rail from './components/Rail.tsx';
import WorkspaceBar from './components/WorkspaceBar.tsx';
import ProfileModal from './components/ProfileModal.tsx';
import NotificationBanner from './components/NotificationBanner.tsx';
import LaptopBanners from './components/LaptopBanners.tsx';
import Sidebar from './components/Sidebar.tsx';
import TaskPage from './components/TaskPage.tsx';
import TeamModal from './components/TeamModal.tsx';
import TopBar from './components/TopBar.tsx';
import WorkspaceSettingsModal from './components/WorkspaceSettingsModal.tsx';
import { agentEditor, connectWebSocket, useStore } from './store.ts';
import { followHash, trackNav } from './nav.ts';
import { ContextMenu } from './menu.tsx';
import Viewer from './components/Viewer.tsx';
import { startNotifications } from './notify.ts';

const SB_KEY = 'sidebarWidth';
const SB_MIN = 200;
const SB_MAX = 480;
const clampSb = (n: number) => Math.min(SB_MAX, Math.max(SB_MIN, n));

export default function App() {
  const [sbWidth, setSbWidth] = useState(() => {
    try { return clampSb(Number(localStorage.getItem(SB_KEY)) || 260); } catch { return 260; }
  });
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sbWidth;
    let w = startW;
    const move = (ev: PointerEvent) => { w = clampSb(startW + ev.clientX - startX); setSbWidth(w); };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.userSelect = '';
      try { localStorage.setItem(SB_KEY, String(w)); } catch { /* ignore */ }
    };
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const load = useStore((s) => s.load);
  const detailsOpen = useStore((s) => s.details.open);
  const membersConv = useStore((s) => s.conversations.find((c) => c.id === s.membersFor));
  const closeMembers = useStore((s) => s.closeMembers);
  const agentPage = useStore((s) => s.agentPage);
  const panel = useStore((s) => s.panel);
  const view = useStore((s) => s.view);
  // Creating or editing an agent is a page of its own: it replaces the view (and the sidebar) until you leave it.
  const editor = useStore(agentEditor);
  useEffect(() => {
    void load().then(followHash);
    const onHash = () => void followHash();
    window.addEventListener('hashchange', onHash);
    const stopWs = connectWebSocket();
    const stopNav = trackNav();
    const stopNotify = startNotifications();
    return () => { stopWs(); stopNav(); stopNotify(); window.removeEventListener('hashchange', onHash); };
  }, [load]);
  // Coming back to the tab reads what arrived in the open conversation meanwhile.
  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === 'visible') useStore.getState().onVisible(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  const chat = view === 'chat' && !editor;
  const columns = chat ? `72px ${sbWidth}px minmax(0,1fr)` : '72px minmax(0,1fr)';
  return (
    <div className="h-screen grid grid-rows-[46px_1fr] grid-cols-[80px_minmax(0,1fr)] overflow-hidden bg-(image:--app-grad)">
      <TopBar />
      <WorkspaceBar />
      <div className="app-body" style={{ gridTemplateColumns: columns }}>
        <Rail />
        {chat && <Sidebar />}
        {chat && <div className="sb-resizer" style={{ left: 72 + sbWidth - 3 }} onPointerDown={startResize} onDoubleClick={() => { setSbWidth(260); try { localStorage.setItem(SB_KEY, '260'); } catch { /* ignore */ } }} role="separator" aria-orientation="vertical" aria-label="Resize sidebar" />}
        {chat && (agentPage ? <AgentPage /> : <MessagePane />)}
        {editor === 'new' && <NewAgentPage />}
        {editor === 'edit' && <EditAgentPage />}
        {!editor && view === 'task' && <TaskPage />}
        {!editor && view === 'activity' && <ActivityPage />}
        {!editor && view === 'agents' && <AgentsPage />}
      </div>
      {panel?.kind === 'newChannel' && <NewChannelModal />}
      {panel?.kind === 'team' && <TeamModal />}
      {panel?.kind === 'addWorkspace' && <AddWorkspaceModal />}
      {panel?.kind === 'workspaceSettings' && <WorkspaceSettingsModal />}
      {panel?.kind === 'profile' && <ProfileModal />}
      {detailsOpen && !editor && <DetailsModal />}
      {membersConv && <MembersModal conv={membersConv} onClose={closeMembers} />}
      <div className="banner-stack"><LaptopBanners /><NotificationBanner /></div>
      <Viewer />
      <ContextMenu />
    </div>
  );
}
