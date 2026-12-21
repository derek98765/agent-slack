import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { describe, expect, it } from 'vitest';
import { APP_TOOLS, type Approval } from 'shared';
import { ensureAdmin } from '../src/admin.ts';
import { createAppTools } from '../src/appTool.ts';
import { CHANNEL_NOTES_FILE, openCodexAppTools } from '../src/codexAppTools.ts';
import { openTestDb } from '../src/db.ts';
import { EngineSwitcher } from '../src/engineSwitch.ts';
import { EventBus } from '../src/events.ts';
import { Orchestrator } from '../src/orchestrator.ts';
import { ApprovalBroker } from '../src/permissions.ts';
import type { RunTurnInput } from '../src/runner.ts';
import { TurnCoordinator } from '../src/turns.ts';

async function setup(run: (input: RunTurnInput, approvals: ApprovalBroker, bus: EventBus) => Promise<void>) {
  const dataDir = mkdtempSync(join(tmpdir(), 'stage42-codex-'));
  const db = await openTestDb(join(dataDir, 'agents'));
  const chief = db.createAgent({ name: 'Test Chief', engine: 'codex', sandbox: 'danger-full-access' });
  const agent = db.createAgent({ name: 'Another Agent', engine: 'codex' });
  const ws = await db.createWorkspace({ name: 'Local Project', path: dataDir });
  await db.setSetting('admin_id', chief.id);
  await ensureAdmin(db);
  await db.setSetting('selected_workspace_id', ws.id);
  const dm = (await db.conversationsForAgent(chief.id)).find(c => c.kind === 'direct')!;
  const channel = await db.createConversation({ kind: 'group', title: 'test-channel', workspaceId: ws.id });
  await db.addMember(channel.id, chief.id);
  await db.addMember(channel.id, agent.id);
  const bus = new EventBus();
  const approvals = new ApprovalBroker({ db, bus });
  const turns = new TurnCoordinator({
    db, bus, dataDir, approvals,
    appTools: channelId => createAppTools({
      channelId,
      fetch: async (url, init) => {
        if (url === '/api/agents') return Response.json(db.listAgents());
        if (url === '/api/team-skills') return Response.json({ agents: {}, templates: [] });
        if (url === `/api/agents/${agent.id}` && init.method === 'PUT') return Response.json(db.updateAgent(agent.id, JSON.parse(String(init.body))));
        throw new Error(`Unexpected route: ${url}`);
      },
    }),
    run: async (input) => {
      await run(input, approvals, bus);
      return { text: 'Done.', blocks: [{ type: 'text', text: 'Done.' }], sessionId: input.agent.engine === 'codex' ? 'codex:test' : 'claude-test', costUsd: null, error: null };
    },
  });
  return { db, chief, agent, dm, channel, turns, ws, bus };
}

async function connect(bridge: NonNullable<Awaited<ReturnType<typeof openCodexAppTools>>>) {
  const client = new Client({ name: 'stage42-test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(bridge.url), { requestInit: { headers: { Authorization: `Bearer ${bridge.token}` } } }));
  return client;
}

describe('Codex admin app tools', () => {
  it('allows only the active admin turn to connect, and waits for an ask-first decision before changing data', async () => {
    let address = '';
    let t: Awaited<ReturnType<typeof setup>>;
    t = await setup(async (input, approvals, bus) => {
      const bridge = await openCodexAppTools(input);
      if (!bridge) throw new Error('Expected the admin MCP server');
      address = bridge.url;
      const deniedRequest = await fetch(address, { method: 'POST', body: '{}' });
      expect(deniedRequest.status).toBe(403);
      const client = await connect(bridge);
      try {
        expect((await client.listTools()).tools.map(tool => tool.name).sort()).toEqual(APP_TOOLS.filter(tool => !tool.main).map(tool => tool.name).sort());
        expect((await client.callTool({ name: 'list_agents', arguments: {} })).content).toMatchObject([{ text: expect.stringContaining(t.agent.name) }]);
        const requested = new Promise<Approval>((resolve) => {
          const off = bus.subscribe(e => { if (e.type === 'approval.requested') { off(); resolve(e.approval); } });
        });
        const updating = client.callTool({ name: 'update_agent', arguments: { agent: t.agent.name, description: 'approved' } });
        const approval = await requested;
        expect(approval).toMatchObject({ agentId: t.chief.id, conversationId: t.dm.id, toolName: 'mcp__app__update_agent' });
        expect(t.db.getAgent(t.agent.id)?.description).not.toBe('approved');
        await approvals.resolve(approval.id, 'allow');
        expect((await updating).content).toMatchObject([{ text: expect.stringContaining('Updated') }]);
        expect(t.db.getAgent(t.agent.id)?.description).toBe('approved');

        const cancelled = new Promise<Approval>((resolve) => {
          const off = bus.subscribe(e => { if (e.type === 'approval.resolved') { off(); resolve(e.approval); } });
        });
        const requestBeforeStop = new Promise<Approval>((resolve) => {
          const off = bus.subscribe(e => { if (e.type === 'approval.requested') { off(); resolve(e.approval); } });
        });
        const waiting = client.callTool({ name: 'update_agent', arguments: { agent: t.agent.name, description: 'cancelled' } })
          .then(result => result.isError === true, () => true);
        const pending = await requestBeforeStop;
        t.turns.stop(t.dm.id);
        expect(await cancelled).toMatchObject({ id: pending.id, status: 'denied' });
        expect(await waiting).toBe(true);
        expect(t.db.getAgent(t.agent.id)?.description).toBe('approved');
      } finally { await client.close(); await bridge.close(); }
    });
    try {
      expect(await t.turns.startTurn(t.dm.id, t.chief.id, 'Adjust the description').done).toMatchObject({ error: null });
      await expect(fetch(address)).rejects.toThrow();
    } finally { await t.db.close(); }
  });

  it('preserves a previous DM handover when the idle chief changes provider', async () => {
    const seen: RunTurnInput[] = [];
    const t = await setup(async (input) => { seen.push(input); });
    const orchestrator = new Orchestrator({ db: t.db, bus: t.bus, turns: t.turns });
    const switcher = new EngineSwitcher({ db: t.db, bus: t.bus, turns: t.turns, orchestrator });
    try {
      const earlier = await t.db.insertMessage({ conversationId: t.dm.id, sender: 'user', text: 'Earlier topic' });
      await t.db.handovers.set({
        conversationId: t.dm.id, agentId: t.chief.id, fromEngine: 'claude', toEngine: 'codex',
        text: 'Prior handover: review the billing checklist.', upToMessageId: earlier.id,
      });
      await t.db.upsertSession({ conversationId: t.dm.id, agentId: t.chief.id, workspaceId: t.ws.id, claudeSessionId: 'codex:old', costUsd: 0 });
      await switcher.switchIdle(t.db.getAgent(t.chief.id)!, {
        engine: 'claude', model: 'sonnet', sandbox: 'workspace-write', mindId: null, networkAccess: false,
      });
      expect((await t.db.getSession(t.dm.id, t.chief.id, t.ws.id))?.claudeSessionId ?? null).toBeNull();
      const convo = (await t.db.getConversation(t.dm.id))!;
      expect(convo.members[0]).toMatchObject({ id: t.chief.id, engine: 'claude' });
      const followup = await t.db.insertMessage({ conversationId: t.dm.id, sender: 'user', text: 'Resume where we left off.' });
      orchestrator.handleUserMessage(convo, followup);
      await orchestrator.whenIdle(t.dm.id);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ sessionId: null, agent: { engine: 'claude' } });
      expect(seen[0].prompt).toContain('Prior handover: review the billing checklist.');
      expect(seen[0].prompt).toContain('Resume where we left off.');
    } finally { await t.db.close(); }
  });

  it('keeps a channel admin read-only, adds only its scoped note tool, and uses a Codex model for plans', async () => {
    let count = 0;
    let t: Awaited<ReturnType<typeof setup>>;
    t = await setup(async (input) => {
      count++;
      if (count === 3) {
        expect(input.appToolDefinitions).toBeUndefined();
        expect(await openCodexAppTools(input)).toBeNull();
        return;
      }
      expect(input.agent).toMatchObject({ sandbox: 'read-only', inChannel: true });
      if (input.plan) expect(input.agent.model).toBe('gpt-6.2-sol');
      const bridge = await openCodexAppTools(input);
      if (!bridge) throw new Error('Expected channel app tools');
      const client = await connect(bridge);
      try {
        const names = (await client.listTools()).tools.map(tool => tool.name).sort();
        const channelNames = APP_TOOLS.filter(tool => tool.channel && (!input.plan || tool.name.startsWith('list_'))).map(tool => tool.name);
        expect(names).toEqual(input.plan ? channelNames.sort() : [...channelNames, 'remember_note'].sort());
        if (input.plan) return;
        expect(await client.callTool({ name: 'remember_note', arguments: { text: 'Prefers a short progress reply.' } })).toMatchObject({ content: [{ text: 'Saved to your channel notes.' }] });
        const note = readFileSync(join(input.memoryDir, 'memory', CHANNEL_NOTES_FILE), 'utf8');
        expect(note).toContain('Prefers a short progress reply.');
        expect(await client.callTool({ name: 'remember_note', arguments: { text: 'Prefers a short progress reply.' } })).toMatchObject({ content: [{ text: 'This note is already saved.' }] });
      } finally { await client.close(); await bridge.close(); }
    });
    try {
      expect(await t.turns.startTurn(t.channel.id, t.chief.id, 'Coordinate the work').done).toMatchObject({ error: null });
      expect(await t.turns.startTurn(t.channel.id, t.chief.id, 'Plan', { plan: true }).done).toMatchObject({ error: null });
      expect(await t.turns.startTurn(t.channel.id, t.agent.id, 'Help').done).toMatchObject({ error: null });
      expect(count).toBe(3);
    } finally { await t.db.close(); }
  });
});
