import { useStore } from '../store.ts';
import AgentForm from './AgentForm.tsx';

export default function NewAgentModal() {
  const closePanel = useStore((s) => s.closePanel);
  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-30" onClick={closePanel}>
      <div className="bg-white rounded-xl shadow-2xl w-[560px] max-h-[90vh] overflow-y-auto p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-black text-[22px]">New agent</h2>
        <AgentForm onCancel={closePanel} />
      </div>
    </div>
  );
}
