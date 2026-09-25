import { useStore } from '../store.ts';
import AgentForm from './AgentForm.tsx';
import Icon from './Icon.tsx';

export default function NewAgentModal() {
  const closePanel = useStore((s) => s.closePanel);
  return (
    <div className="fixed inset-0 bg-black/40 grid place-items-center z-30">
      <div className="relative bg-white rounded-xl shadow-2xl w-[560px] max-h-[90vh] overflow-y-auto p-5 space-y-4">
        <h2 className="font-black text-[22px]">New agent</h2>
        <AgentForm onCancel={closePanel} />
        <button className="icon-btn absolute !mt-0 top-3 right-3" onClick={closePanel} aria-label="Close" title="Close"><Icon name="x" size={16} /></button>
      </div>
    </div>
  );
}
