import type { Message } from 'shared';

/** What an agent's last finished turn edited: how many files, and the lines added and removed in them (`lines` is
 *  null when no file has a text diff, such as a binary one, so a card says only "Edited 1 file"). */
export interface EditedSummary { files: number; lines: { added: number; removed: number } | null }

/** Added and removed lines in one file's unified diff; git's `+++` / `---` header lines are not counted. */
export function patchLines(patch: string): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  let inHunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith('@@')) inHunk = true;
    else if (!inHunk) continue;
    else if (line.startsWith('+')) added += 1;
    else if (line.startsWith('-')) removed += 1;
  }
  return { added, removed };
}

/** For each agent, what it edited since the user's last message: every reply of its after that, so a build and its
 *  fix round add up. A file edited twice counts once as a file, and its lines add up. An agent that edited nothing in
 *  that time has no entry. */
export function editedByAgent(messages: Message[]): Map<string, EditedSummary> {
  const asked = messages.map((message) => message.sender === 'user' || message.kind === 'relay').lastIndexOf(true);
  const paths = new Map<string, Set<string>>();
  const lines = new Map<string, { added: number; removed: number } | null>();
  for (const message of messages.slice(asked + 1)) {
    if (message.sender !== 'agent' || !message.agentId) continue;
    for (const block of message.blocks) {
      if (block.type !== 'file_changes') continue;
      for (const { path, patch } of block.files) {
        const id = message.agentId;
        paths.set(id, (paths.get(id) ?? new Set()).add(path));
        if (!patch.includes('\n@@')) { if (!lines.has(id)) lines.set(id, null); continue; }
        const n = patchLines(patch);
        const so = lines.get(id) ?? { added: 0, removed: 0 };
        lines.set(id, { added: so.added + n.added, removed: so.removed + n.removed });
      }
    }
  }
  return new Map([...paths].map(([id, files]) => [id, { files: files.size, lines: lines.get(id) ?? null }]));
}
