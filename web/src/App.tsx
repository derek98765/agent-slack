import { useEffect } from 'react';
import DetailsPanel from './components/DetailsPanel.tsx';
import ImportAgentsModal from './components/ImportAgentsModal.tsx';
import MessagePane from './components/MessagePane.tsx';
import NewAgentModal from './components/NewAgentModal.tsx';
import NewChannelModal from './components/NewChannelModal.tsx';
import ProfileModal from './components/ProfileModal.tsx';
import Sidebar from './components/Sidebar.tsx';
import TopBar from './components/TopBar.tsx';
import { connectWebSocket, useStore } from './store.ts';

export default function App() {
  const load = useStore((s) => s.load);
  const detailsOpen = useStore((s) => s.details.open);
  const panel = useStore((s) => s.panel);
  useEffect(() => {
    void load();
    return connectWebSocket();
  }, [load]);
  return (
    <div className="h-screen grid overflow-hidden" style={{ gridTemplateRows: '40px 1fr', gridTemplateColumns: detailsOpen ? '260px minmax(0,1fr) 340px' : '260px minmax(0,1fr)' }}>
      <TopBar />
      <Sidebar />
      <MessagePane />
      {detailsOpen && <DetailsPanel />}
      {panel?.kind === 'new' && <NewAgentModal />}
      {panel?.kind === 'newChannel' && <NewChannelModal />}
      {panel?.kind === 'import' && <ImportAgentsModal />}
      {panel?.kind === 'profile' && <ProfileModal />}
    </div>
  );
}
