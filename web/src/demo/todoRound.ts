/** One To-do task (todoScript.ts) played in its own work channel: the Manager hands it out, one agent builds it, the QA
 *  Reviewer checks it, and the Manager wraps up. */
import type { Agent, ConversationWithMembers, Message, ServerEvent, Task } from 'shared';
import { createStage } from './channelStage.ts';
import type { TodoScript } from './todoScript.ts';

export interface TodoSetup {
  emit: (e: ServerEvent) => void;
  speed: number;
  id: (prefix: string) => string;
  store: (message: Message) => void;
  channel: ConversationWithMembers;
  task: Task;
  projectPath: string;
  script: TodoScript;
  team: { manager: Agent; builder: Agent; qa: Agent };
}

export function createTodoRound({ script, team, ...setup }: TodoSetup) {
  const { channel, task, projectPath } = setup;
  const { manager, builder, qa } = team;
  const stage = createStage({
    ...setup, manager, branch: channel.branch!, worktree: `${projectPath}/.worktrees/${channel.title}`,
    hashes: script.commit ? { [script.commit.subject]: script.commit.hash } : {},
  });
  const { wait, begin, schedule, waveStarts, waveEnds, turn, join, wt } = stage;
  let state: 'playing' | 'stopped' | 'done' = 'playing';
  let end: (finished: boolean) => void;
  /** Settles once: true when the work was finished, false when it was stopped. */
  const ended = new Promise<boolean>((done) => { end = done; });

  const play = async () => {
    begin();
    const [route] = schedule([manager.id], null);
    waveStarts();
    await turn(manager, route, {
      steps: [], kind: 'routing', costUsd: script.files.length ? 0.012 : 0,
      reply: `@${builder.name}: ${script.build}\nTHEN\n@${qa.name}: ${script.check}`,
    });
    waveEnds();
    join([builder, qa]);
    await wait(500);

    const [build] = schedule([builder.id], manager.id);
    const [check] = schedule([qa.id], manager.id);
    const [wrapUp] = schedule([manager.id], null);
    waveStarts();
    await turn(builder, build, { task: script.build, steps: script.buildSteps(wt), reply: script.built, files: script.files, commit: script.commit?.subject, costUsd: script.costUsd[0] });
    waveEnds();
    await wait(500);
    await turn(qa, check, { task: script.check, steps: script.checkSteps(wt), reply: script.checked, costUsd: script.costUsd[1] });
    waveEnds();
    await wait(500);
    await turn(manager, wrapUp, { steps: [], reply: script.done, costUsd: script.files.length ? 0.008 : 0 });
    waveEnds();
    stage.taskChanged({ lastReport: script.done.split('\n')[0] });
    state = 'done';
    end(true);
  };

  return {
    task, channel, ended,
    handle: stage.handle, worktree: stage.worktree, queue: stage.queue,
    state: () => state,
    play: () => { void play(); return ended; },
    stop: () => {
      if (state !== 'playing') return;
      state = 'stopped';
      stage.stop();
      end(false);
    },
  };
}
