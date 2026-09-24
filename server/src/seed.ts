import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.ts';

export function ensureSeed(db: Db, dataDir: string): void {
  if (db.listAgents().length) return;
  const workspace = join(dataDir, 'workspace');
  mkdirSync(workspace, { recursive: true });
  const agent = db.createAgent({
    name: 'Assistant',
    avatar: '✨',
    persona: 'A friendly, concise general-purpose coding assistant.',
    workingDir: workspace,
  });
  const conv = db.createConversation({ kind: 'direct', title: agent.name });
  db.addMember(conv.id, agent.id);
}
