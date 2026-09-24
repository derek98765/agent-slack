import { useEffect } from 'react';
import Sidebar from './components/Sidebar.tsx';
import Thread from './components/Thread.tsx';
import { connectWebSocket, useStore } from './store.ts';

export default function App() {
  const load = useStore((s) => s.load);
  useEffect(() => {
    void load();
    return connectWebSocket();
  }, [load]);
  return (
    <div className="h-screen flex">
      <Sidebar />
      <Thread />
    </div>
  );
}
