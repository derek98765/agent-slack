import { useEffect } from 'react';
import ActivityPage from './components/ActivityPage.tsx';
import AddWorkspaceModal from './components/AddWorkspaceModal.tsx';
import AgentPage from './components/AgentPage.tsx';
import DetailsModal from './components/DetailsModal.tsx';
import ImportAgentsModal from './components/ImportAgentsModal.tsx';
import MessagePane from './components/MessagePane.tsx';
import NewAgentModal from './components/NewAgentModal.tsx';
import NewChannelModal from './components/NewChannelModal.tsx';
import Rail from './components/Rail.tsx';
import WorkspaceBar from './components/WorkspaceBar.tsx';
import ProfileModal from './components/ProfileModal.tsx';
import Sidebar from './components/Sidebar.tsx';
import TaskPage from './components/TaskPage.tsx';
import TopBar from './components/TopBar.tsx';
import WorkspaceSettingsModal from './components/WorkspaceSettingsModal.tsx';
import { connectWebSocket, useStore } from './store.ts';
import { trackNav } from './nav.ts';

export default function App() {
  const load = useStore((s) => s.load);
  const detailsOpen = useStore((s) => s.details.open);
  const agentPage = useStore((s) => s.agentPage);
  const panel = useStore((s) => s.panel);
  const view = useStore((s) => s.view);
  useEffect(() => {
    void load();
    const stopWs = connectWebSocket();
    const stopNav = trackNav();
    return () => { stopWs(); stopNav(); };
  }, [load]);
  // Coming back to the tab reads what arrived in the open conversation meanwhile.
  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === 'visible') useStore.getState().onVisible(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  const chat = view === 'chat';
  const columns = chat ? '70px 260px minmax(0,1fr)' : '70px minmax(0,1fr)';
  return (
    <div className="h-screen grid overflow-hidden" style={{ gridTemplateRows: '40px 1fr', gridTemplateColumns: '68px minmax(0,1fr)', background: 'var(--app-grad)' }}>
      <TopBar />
      <WorkspaceBar />
      <div className="app-body" style={{ gridTemplateColumns: columns }}>
        <Rail />
        {chat && <Sidebar />}
        {chat && (agentPage ? <AgentPage /> : <MessagePane />)}
        {view === 'task' && <TaskPage />}
        {view === 'activity' && <ActivityPage />}
      </div>
      {panel?.kind === 'new' && <NewAgentModal />}
      {panel?.kind === 'newChannel' && <NewChannelModal />}
      {panel?.kind === 'import' && <ImportAgentsModal />}
      {panel?.kind === 'addWorkspace' && <AddWorkspaceModal />}
      {panel?.kind === 'workspaceSettings' && <WorkspaceSettingsModal />}
      {panel?.kind === 'profile' && <ProfileModal />}
      {detailsOpen && <DetailsModal />}
    </div>
  );
}
