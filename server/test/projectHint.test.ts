import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { namedProject, pathsIn, projectHint } from 'shared';
import { projectFolderFor } from '../src/dmProject.ts';

const HOME = '/Users/me';
const ws = [
  { id: 'ops', name: 'opstack', path: '/Users/me/Projects/opstack' },
  { id: 'as', name: 'agent-slack', path: '/Users/me/Projects/agent-slack' },
  { id: 'hm', name: 'Hello Minds', path: '/Users/me/Projects/hello-minds' },
  { id: 'web', name: 'web', path: '/Users/me/Projects/web' },
  { id: 'api', name: 'api', path: null },
];
const hint = (text: string) => {
  const h = projectHint(text, ws, HOME);
  return h && (h.kind === 'folder' ? `folder ${h.paths.join(' ')}` : `${h.kind} ${h.workspace.id}${h.kind === 'move' ? ` (${h.via})` : ''}`);
};

describe('a DM naming a project in plain words or giving a folder path', () => {
  it('a clear project name moves', () => {
    expect(hint('work on opstack')).toBe('move ops (name)');
    expect(hint('In opstack, add a sync script')).toBe('move ops (name)');
    expect(hint('fix the readme in the agent-slack repo')).toBe('move as (name)');
    expect(hint('can you look at hello minds project?')).toBe('move hm (name)');
    expect(hint('switch to Hello Minds')).toBe('move hm (name)');
    expect(hint('the agent_slack codebase has a bug')).toBe('move as (name)');
  });

  it('a path inside a project moves there, the deepest project first; ~ is the home folder', () => {
    expect(hint('look at ~/Projects/opstack/agent-memory/README.md')).toBe('move ops (path)');
    expect(hint('the file /Users/me/Projects/agent-slack/server/src/app.ts:1157 is wrong')).toBe('move as (path)');
    expect(hint('in `~/Projects/web/`')).toBe('move web (path)'); // inline code still counts for a path
    const nested = [...ws, { id: 'inner', name: 'inner', path: '/Users/me/Projects/opstack/inner' }];
    expect(projectHint('edit ~/Projects/opstack/inner/x.ts', nested, HOME)).toMatchObject({ kind: 'move', workspace: { id: 'inner' } });
    expect(hint('~/Projects/opstack/../agent-slack/web')).toBe('move as (path)');
  });

  it('a path in no project is offered as a folder; routes, the home folder and URLs are not paths', () => {
    expect(hint('set up ~/Projects/foo please')).toBe('folder /Users/me/Projects/foo');
    expect(hint('the /api route returns 500')).toBeNull();
    expect(hint('open https://example.com/Users/me/Projects/foo')).toBeNull();
    expect(hint('my home is ~ and ~/')).toBeNull();
    expect(pathsIn('copy /tmp/a/b, then ~/x.', HOME)).toEqual(['/tmp/a/b', '/Users/me/x']);
    expect(pathsIn('```\ncd ~/Projects/foo\n```', HOME)).toEqual([]);
  });

  it('a common-word name is not moved to on a passing mention: asked at the end of a clause, moved on a clear cue', () => {
    expect(hint('the web is slow today')).toBeNull();
    expect(hint('build a web page')).toBeNull();
    expect(hint('search on the web.')).toBeNull();
    expect(hint('go to the web')).toBeNull();
    expect(hint('put it in the api')).toBeNull();
    expect(hint('this works in web browsers')).toBeNull(); // not the end of a clause
    expect(hint('build me a web project')).toBeNull(); // no article: a kind of project, not ours
    expect(hint('fix the login bug in web.')).toBe('ask web');
    expect(hint('fix the login bug in web')).toBe('ask web');
    expect(hint('fix the login bug in the web project')).toBe('move web (name)');
    expect(hint('move this chat to web')).toBe('move web (name)');
    expect(hint('the repo called api')).toBe('move api (name)'); // its folder isn't set here: the server asks instead
  });

  it('a negation anywhere earlier in the clause cancels the name; a new clause or "don\'t forget" does not', () => {
    const qa = [...ws, { id: 'qa', name: 'qademo', path: '/Users/me/Projects/qademo' }];
    const h = (t: string) => projectHint(t, qa, HOME);
    expect(h("I don't want to work on qademo today, just help me write a short poem.")).toBeNull();
    expect(h("we're not going to work in qademo")).toBeNull();
    expect(h('never planning to touch anything in opstack')).toBeNull();
    expect(h('I no longer want the agent-slack repo')).toBeNull();
    expect(h("don't forget: work on opstack")).toMatchObject({ kind: 'move', workspace: { id: 'ops' } });
    expect(h("don't forget to work on opstack")).toMatchObject({ kind: 'move', workspace: { id: 'ops' } });
    expect(h("I don't know much about it, but work on opstack")).toMatchObject({ kind: 'move', workspace: { id: 'ops' } });
    expect(h("not today. Tomorrow, work on opstack")).toMatchObject({ kind: 'move', workspace: { id: 'ops' } });
  });

  it('a comparison or a past mention does not move the chat', () => {
    expect(hint('do it like in opstack')).toBeNull();
    expect(hint('as we did in opstack, do it here')).toBeNull();
    expect(hint('the bug I saw in opstack last week')).toBe('ask ops'); // a past mention asks instead of moving
    expect(hint('opstack: I saw it in opstack yesterday')).toBe('ask ops');
    expect(hint('unlike in opstack, here we keep it simple')).toBeNull();
    expect(hint('same as in opstack')).toBeNull();
    expect(hint("I'd like to work on opstack")).toBe('move ops (name)');
    // Past words after the name, or in a clause that starts with an instruction, describe the work: still a move.
    const qa = [...ws, { id: 'qa', name: 'qademo', path: '/Users/me/Projects/qademo' }];
    expect(projectHint('Work in qademo and fix the test that was failing.', qa, HOME)).toMatchObject({ kind: 'move', workspace: { id: 'qa' } });
    expect(hint('fix the build in opstack that was broken')).toBe('move ops (name)');
    expect(hint('check what was wrong in opstack')).toBe('move ops (name)');
    expect(hint('can you check what was wrong in opstack?')).toBe('move ops (name)');
    expect(hint("I'd like you to work on opstack today")).toBe('move ops (name)');
  });

  it('names in code, paths, mentions or negations do not count; different projects cancel out', () => {
    expect(hint('run `in opstack` literally')).toBeNull();
    expect(hint('not in opstack, in agent-slack')).toBe('move as (name)');
    expect(hint("don't work on opstack")).toBeNull();
    expect(hint('opstack-cli is a tool')).toBeNull();
    expect(hint('in opstack.ts there is a bug')).toBeNull();
    expect(hint('in opstack and in agent-slack')).toBeNull();
    expect(hint('in agent-slack, copy ~/Projects/opstack/sync.sh')).toBeNull(); // name and path disagree
    expect(hint('in agent-slack, see ~/Projects/agent-slack/README.md')).toBe('move as (path)');
    expect(namedProject('in Hello Minds', [...ws, { id: 'h', name: 'Hello', path: null }])?.workspace.id).toBe('hm'); // the longer name
    expect(hint('hello, how are you?')).toBeNull();
  });
});

describe('projectFolderFor: what a folder outside every project is added as', () => {
  const root = mkdtempSync(join(tmpdir(), 'pff-'));
  const home = join(root, 'home');
  const data = join(root, 'data');
  const repo = join(home, 'Projects', 'foo');
  mkdirSync(join(repo, '.git'), { recursive: true });
  mkdirSync(join(repo, 'src', 'deep'), { recursive: true });
  writeFileSync(join(repo, 'src', 'a.ts'), '');
  mkdirSync(join(home, 'loose'), { recursive: true });
  mkdirSync(join(data, 'scratch', 'c1'), { recursive: true });
  const opts = { home, dataDir: data, projects: [join(home, 'Projects', 'bar')] };

  it('the git repo around it, else the folder; a file gives its folder', () => {
    expect(projectFolderFor(join(repo, 'src', 'deep'), opts)).toBe(repo);
    expect(projectFolderFor(join(repo, 'src', 'a.ts'), opts)).toBe(repo);
    expect(projectFolderFor(join(home, 'loose'), opts)).toBe(join(home, 'loose'));
  });

  it('nothing for a missing path, the home folder or above, the app data, or a folder holding projects', () => {
    expect(projectFolderFor(join(home, 'nope'), opts)).toBeNull();
    expect(projectFolderFor(home, opts)).toBeNull();
    expect(projectFolderFor(root, opts)).toBeNull();
    expect(projectFolderFor(join(data, 'scratch', 'c1'), opts)).toBeNull();
    expect(projectFolderFor(join(home, 'Projects'), opts)).toBeNull();
  });
});
