import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import FirstRun from './components/FirstRun.tsx';
import { useSetup } from './setup.ts';
import ActivityPage from './components/ActivityPage.tsx';
import AdminModal from './components/AdminModal.tsx';
import { CleanupModal } from './components/CleanupCard.tsx';
import AddWorkspaceModal from './components/AddWorkspaceModal.tsx';
import AgentPage from './components/AgentPage.tsx';
import AgentsPage from './components/AgentsPage.tsx';
import DetailsModal from './components/DetailsModal.tsx';
import MembersModal from './components/MembersModal.tsx';
import MessagePane from './components/MessagePane.tsx';
import NewAgentPage from './components/NewAgentPage.tsx';
import EditAgentPage from './components/EditAgentPage.tsx';
import NewChannelModal from './components/NewChannelModal.tsx';
import HqChannelsModal from './components/HqChannelsModal.tsx';
import Rail from './components/Rail.tsx';
import AccountSettingsModal from './components/AccountSettingsModal.tsx';
import NotificationBanner from './components/NotificationBanner.tsx';
import LaptopBanners from './components/LaptopBanners.tsx';
import OneBanner from './components/OneBanner.tsx';
import Sidebar from './components/Sidebar.tsx';
import TaskPage from './components/TaskPage.tsx';
import TopBar from './components/TopBar.tsx';
import WorkspaceSettingsModal from './components/WorkspaceSettingsModal.tsx';
import { SidePaneSlot } from './components/SidePane.tsx';
import { agentEditor, connectWebSocket, useStore } from './store.ts';
import { followHash, trackNav } from './nav.ts';
import { ContextMenu } from './menu.tsx';
import Viewer from './components/Viewer.tsx';
import { startNotifications } from './notify.ts';
import { stage, type StageMove } from './motion.ts';
import LaterEnters from './components/LaterEnters.tsx';
import { DialogHost } from './dialog.tsx';
import { TooltipHost } from './tooltip.tsx';

const SB_KEY = 'sidebarWidth';
const SB_MIN = 180;
const SB_MAX = 432;
const clampSb = (n: number) => Math.min(SB_MAX, Math.max(SB_MIN, n));

export default function App() {
  return <FirstRun><AgentChat /></FirstRun>;
}

function AgentChat() {
  const [sbWidth, setSbWidth] = useState(() => {
    try { return clampSb(Number(localStorage.getItem(SB_KEY)) || 234); } catch { return 234; }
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
  const membersDialog = useStore((s) => s.membersDialog);
  const membersConv = useStore((s) => s.conversations.find((c) => c.id === s.membersDialog?.channelId));
  const closeMembers = useStore((s) => s.closeMembers);
  const agentPage = useStore((s) => s.agentPage);
  const panel = useStore((s) => s.panel);
  const account = useStore((s) => s.account);
  const view = useStore((s) => s.view);
  // Creating or editing an agent is a page of its own: it replaces the view (and the sidebar) until you leave it.
  const editor = useStore(agentEditor);
  useEffect(() => {
    void load().then(async () => {
      const setup = useSetup.getState().state;
      if (!location.hash && setup?.page === 'app' && setup.guidedStep && setup.conversationId) {
        await useStore.getState().openConversation(setup.conversationId);
      } else {
        await followHash();
      }
    });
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
  // Which page fills the stage beside the rail. A full page (Create / Edit agent) comes forward over the view it came
  // from and sinks back out; the side-by-side views (Chat, Tasks, Activity, Agents) fade into each other.
  const pageKey = editor ?? view;
  const move = useStageMove(pageKey, editor !== null);
  const [paneSlot, setPaneSlot] = useState<HTMLDivElement | null>(null);
  const resetSb = () => { setSbWidth(260); try { localStorage.setItem(SB_KEY, '260'); } catch { /* ignore */ } };
  return (
    <MotionConfig reducedMotion="user">
    <SidePaneSlot.Provider value={paneSlot}>
    <div className="h-screen grid grid-rows-[41px_1fr] grid-cols-[65px_minmax(0,1fr)_auto] overflow-hidden bg-(image:--app-grad)">
      <TopBar />
      <Rail />
      <div className="app-stage">
        <AnimatePresence initial={false} custom={move}>
          <motion.div key={pageKey} className={`app-page${chat ? ' chat' : ''}${editor ? ' full' : ''}`} custom={move}
            variants={stage} initial="initial" animate="animate" exit="exit"
            style={chat ? { '--chat-sidebar-width': `${sbWidth}px` } as CSSProperties : undefined}>
            <LaterEnters>
            {chat && <Sidebar />}
            {chat && <div className="sb-resizer" style={{ left: sbWidth - 3 }} onPointerDown={startResize} onDoubleClick={resetSb} role="separator" aria-orientation="vertical" aria-label="Resize sidebar" />}
            {chat && <ChatMain agentPage={agentPage} />}
            {editor === 'new' && <NewAgentPage />}
            {editor === 'edit' && <EditAgentPage />}
            {!editor && view === 'task' && <TaskPage />}
            {!editor && view === 'activity' && <ActivityPage />}
            {!editor && view === 'agents' && <AgentsPage />}
            </LaterEnters>
          </motion.div>
        </AnimatePresence>
      </div>
      {/* A chat's Status or Activity panel: its own card beside the stage (SidePane.tsx). */}
      <div ref={setPaneSlot} className="side-pane-slot" />
      <AnimatePresence>
        {panel?.kind === 'newChannel' && <NewChannelModal key="newChannel" />}
        {panel?.kind === 'hqChannels' && <HqChannelsModal key="hqChannels" />}
        {panel?.kind === 'addWorkspace' && <AddWorkspaceModal key="addWorkspace" />}
        {panel?.kind === 'workspaceSettings' && <WorkspaceSettingsModal key="workspaceSettings" workspaceId={panel.workspaceId} initial={panel.section} />}
        {account && <AccountSettingsModal key="account" initial={account} />}
        {panel?.kind === 'admin' && <AdminModal key={`admin:${panel.agentId}`} agentId={panel.agentId} />}
        {panel?.kind === 'cleanup' && <CleanupModal key="cleanup" messageId={panel.messageId} />}
        {detailsOpen && !editor && <DetailsModal key="details" />}
        {membersDialog && membersConv && <MembersModal key={`members:${membersConv.id}:${membersDialog.screen}`}
          conv={membersConv} initialScreen={membersDialog.screen} onClose={closeMembers} />}
      </AnimatePresence>
      <OneBanner className="banner-stack"><LaptopBanners /><NotificationBanner /></OneBanner>
      <Viewer />
      <ContextMenu />
      <DialogHost />
      <TooltipHost />
    </div>
    </SidePaneSlot.Provider>
    </MotionConfig>
  );
}

/** The chat view's main pane: a conversation, or an agent's profile, fading into each other. */
function ChatMain({ agentPage }: { agentPage: string | null }) {
  return (
    <AnimatePresence initial={false} mode="popLayout">
      <motion.div key={agentPage ? `agent:${agentPage}` : 'chat'} className="grid min-w-0 min-h-0 grid-rows-[minmax(0,1fr)]"
        variants={stage} custom={{ kind: 'fade', dir: 0 } satisfies StageMove} initial="initial" animate="animate" exit="exit">
        <LaterEnters>{agentPage ? <AgentPage agentId={agentPage} /> : <MessagePane />}</LaterEnters>
      </motion.div>
    </AnimatePresence>
  );
}

/** How the stage moves to a new page: a full page coming forward or going back, else a fade. Worked out once per change of
 *  page (during render, so the new page and the one leaving both get it). */
function useStageMove(key: string, full: boolean): StageMove {
  const last = useRef({ key, full, move: { kind: 'fade', dir: 0 } as StageMove });
  if (last.current.key !== key) {
    const was = last.current.full;
    const move: StageMove = full ? { kind: 'page', dir: 1 } : was ? { kind: 'page', dir: -1 } : { kind: 'fade', dir: 0 };
    last.current = { key, full, move };
  }
  return last.current.move;
}
