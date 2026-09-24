import { useEffect } from 'react';
import AddWorkspaceModal from './components/AddWorkspaceModal.tsx';
import DetailsPanel from './components/DetailsPanel.tsx';
import ImportAgentsModal from './components/ImportAgentsModal.tsx';
import MessagePane from './components/MessagePane.tsx';
import NewAgentModal from './components/NewAgentModal.tsx';
import NewChannelModal from './components/NewChannelModal.tsx';
import Placeholder from './components/Placeholder.tsx';
import Rail from './components/Rail.tsx';
import ProfileModal from './components/ProfileModal.tsx';
import Sidebar from './components/Sidebar.tsx';
import TopBar from './components/TopBar.tsx';
import WorkspaceSettingsModal from './components/WorkspaceSettingsModal.tsx';
import { connectWebSocket, useStore } from './store.ts';

export default function App() {
  const load = useStore((s) => s.load);
  const detailsOpen = useStore((s) => s.details.open);
  const panel = useStore((s) => s.panel);
  const view = useStore((s) => s.view);
  useEffect(() => {
    void load();
    return connectWebSocket();
  }, [load]);
  const chat = view === 'chat';
  const columns = chat ? (detailsOpen ? '56px 260px minmax(0,1fr) 340px' : '56px 260px minmax(0,1fr)') : '56px minmax(0,1fr)';
  return (
    <div className="h-screen grid overflow-hidden" style={{ gridTemplateRows: '40px 1fr', gridTemplateColumns: columns }}>
      <TopBar />
      <Rail />
      {chat && <Sidebar />}
      {chat && <MessagePane />}
      {chat && detailsOpen && <DetailsPanel />}
      {view === 'task' && <Placeholder title="Tasks" text="The task board (Backlog, In progress, Review, Done) per workspace arrives in stage 12." />}
      {view === 'activity' && <Placeholder title="Activity" text="Mentions, PM questions, approvals and task changes will show up here in stage 13." />}
      {panel?.kind === 'new' && <NewAgentModal />}
      {panel?.kind === 'newChannel' && <NewChannelModal />}
      {panel?.kind === 'import' && <ImportAgentsModal />}
      {panel?.kind === 'addWorkspace' && <AddWorkspaceModal />}
      {panel?.kind === 'workspaceSettings' && <WorkspaceSettingsModal />}
      {panel?.kind === 'profile' && <ProfileModal />}
    </div>
  );
}
