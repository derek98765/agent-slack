import type { TeamRound, TeamRoundJob } from 'shared';

/** The current round stays available after it drains, until a new user request starts a round. */
export class TeamRounds {
  private readonly rounds = new Map<string, TeamRound>();
  private readonly turnJobs = new Map<string, { conversationId: string; jobId: string }>();
  private readonly activeJobs = new Map<string, Map<string, string>>();
  private nextRound = 0;

  constructor(private readonly publish: (round: TeamRound) => void) {}

  begin(conversationId: string, coordinatorId: string | null): void {
    const round: TeamRound = { conversationId, id: ++this.nextRound, coordinatorId, jobs: [] };
    this.rounds.set(conversationId, round);
    this.publish(round);
  }

  all(): TeamRound[] {
    return [...this.rounds.values()];
  }

  clear(conversationId: string): void {
    this.rounds.delete(conversationId);
    this.activeJobs.delete(conversationId);
    for (const [id, job] of this.turnJobs) {
      if (job.conversationId === conversationId) this.turnJobs.delete(id);
    }
  }

  schedule(conversationId: string, jobs: TeamRoundJob[]): void {
    const current = this.rounds.get(conversationId);
    if (!current || !jobs.length) return;
    this.replace({ ...current, jobs: [...current.jobs, ...jobs] });
  }

  activate(conversationId: string, agentId: string, jobId: string): void {
    const current = this.activeJobs.get(conversationId) ?? new Map();
    current.set(agentId, jobId);
    this.activeJobs.set(conversationId, current);
  }

  deactivate(conversationId: string, agentId: string, jobId: string): void {
    const current = this.activeJobs.get(conversationId);
    if (current?.get(agentId) !== jobId) return;
    current.delete(agentId);
    if (!current.size) this.activeJobs.delete(conversationId);
  }

  start(conversationId: string, agentId: string, turnId: string, at: string): void {
    const current = this.rounds.get(conversationId);
    const jobId = this.activeJobs.get(conversationId)?.get(agentId);
    const job = current?.jobs.find((item) => item.id === jobId && item.phase === 'queued');
    if (!job) return;
    this.turnJobs.set(turnId, { conversationId, jobId: job.id });
    this.update(conversationId, job.id, { phase: 'working', turnId, handedAt: at });
  }

  finish(turnId: string, phase: 'done' | 'stopped' | 'failed', at: string, messageId?: string): void {
    const match = this.turnJobs.get(turnId);
    if (!match) return;
    this.turnJobs.delete(turnId);
    this.update(match.conversationId, match.jobId, { phase, returnedAt: phase === 'done' ? at : undefined, messageId });
  }

  settleWithoutTurn(conversationId: string, jobId: string): void {
    const job = this.rounds.get(conversationId)?.jobs.find((item) => item.id === jobId);
    if (job?.phase === 'queued') this.update(conversationId, jobId, { phase: 'skipped' });
  }

  stop(conversationId: string, agentId?: string): void {
    const current = this.rounds.get(conversationId);
    if (!current) return;
    let changed = false;
    const jobs = current.jobs.map((job): TeamRoundJob => {
      if ((job.phase !== 'queued' && job.phase !== 'working') || (agentId && job.agentId !== agentId)) return job;
      changed = true;
      return { ...job, phase: 'stopped' };
    });
    if (changed) this.replace({ ...current, jobs });
  }

  private update(conversationId: string, jobId: string, patch: Partial<TeamRoundJob>): void {
    const current = this.rounds.get(conversationId);
    if (!current) return;
    const found = current.jobs.find((job) => job.id === jobId);
    if (!found) return;
    const next = found.phase === 'stopped' ? { ...found, messageId: patch.messageId ?? found.messageId } : { ...found, ...patch };
    this.replace({ ...current, jobs: current.jobs.map((job) => job.id === jobId ? next : job) });
  }

  private replace(round: TeamRound): void {
    this.rounds.set(round.conversationId, round);
    this.publish(round);
  }
}
