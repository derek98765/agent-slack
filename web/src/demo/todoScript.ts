/** The first-run demo's To-do tasks: three small ones on the landing page the newsletter round also works on, and what
 *  the agents do when one is started. All of it is scripted: nothing here reaches an agent or a model. */
import type { Task } from 'shared';
import type { Step } from './channelStage.ts';
import * as S from './teamScript.ts';

export interface TodoScript {
  title: string;
  description: string;
  priority: Task['priority'];
  /** The channel's name, and its branch after `chat/`. */
  slug: string;
  /** Who builds it, by name. The QA Reviewer checks it. */
  builder: string;
  /** What the Manager asks of each. */
  build: string;
  check: string;
  /** `wt` gives a file's path in the branch's folder. */
  buildSteps: (wt: (path: string) => string) => Step[];
  built: string;
  files: S.FileChange[];
  commit?: { subject: string; hash: string };
  checkSteps: (wt: (path: string) => string) => Step[];
  checked: string;
  /** The Manager's last message; its first line is the card's report. */
  done: string;
  costUsd: [build: number, check: number];
}

const VISIT_BEFORE = `export function Visit() {
  return (
    <section className="visit" aria-labelledby="visit-title">
      <h2 id="visit-title">Come by</h2>
      <p>12 Harbour Street, next to the old ferry pier.</p>
      <p>Open most days.</p>
    </section>
  );
}
`;
const VISIT_AFTER = `import { todayHours } from '../lib/hours';

export function Visit() {
  return (
    <section className="visit" aria-labelledby="visit-title">
      <h2 id="visit-title">Come by</h2>
      <p>12 Harbour Street, next to the old ferry pier.</p>
      <p>{todayHours(new Date())}</p>
    </section>
  );
}
`;
const HOURS_TS = `/** Opening hours by weekday, Sunday first. Null when we're closed. */
const HOURS: (readonly [string, string] | null)[] = [
  ['9:00', '16:00'],
  null,
  ['7:30', '17:00'],
  ['7:30', '17:00'],
  ['7:30', '17:00'],
  ['7:30', '19:00'],
  ['9:00', '19:00'],
];

export function todayHours(now: Date): string {
  const today = HOURS[now.getDay()];
  return today ? \`Open today, \${today[0]} to \${today[1]}\` : 'Closed today';
}
`;
const FOOTER_BEFORE = `export function Footer() {
  return (
    <footer className="footer">
      <p>12 Harbour Street</p>
      <a href="https://maps.example.com/?q=">Find us on the map</a>
    </footer>
  );
}
`;
const FOOTER_AFTER = FOOTER_BEFORE.replace('?q="', '?q=12+Harbour+Street"');
const MENU_BEFORE = `.menu { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-6); }
.menu h3 { font: 700 20px/26px var(--font-display); }
.menu p { font: 13px/18px var(--font-body); color: var(--color-roast-600); }
`;
const MENU_AFTER = `.menu { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--space-6); }
.menu h3 { font: 700 20px/26px var(--font-display); }
.menu p { font: 16px/24px var(--font-body); color: var(--color-roast-600); }

@media (max-width: 639px) {
  .menu { grid-template-columns: 1fr; gap: var(--space-4); }
}
`;

const typecheck: Step = { tool: 'Bash', input: { command: 'npm run typecheck', description: 'Typecheck the project' }, result: '> tsc --noEmit\n', ms: 1600 };
const commit = (slug: string, { subject, hash }: { subject: string; hash: string }, files: number): Step => ({
  tool: 'Bash', input: { command: `git commit -am "${subject}"`, description: 'Commit the work' },
  result: `[chat/${slug} ${hash.slice(0, 7)}] ${subject}\n ${files} file${files === 1 ? '' : 's'} changed`, ms: 700,
});
const review = (files: S.FileChange[]): Step => ({
  tool: 'Bash', input: { command: 'git diff main...HEAD', description: 'Review the change' }, result: files.map((f) => f.patch).join(''), ms: 900,
});
const branchLine = (slug: string) => `The work is on the branch \`chat/${slug}\`. Open **Code changes** to see it or merge it.`;

const hours = {
  slug: 'opening-hours', commit: { subject: 'Show today’s opening hours', hash: '2d7f40b18e' },
  files: [S.newFile('src/lib/hours.ts', HOURS_TS), S.editFile('src/components/Visit.tsx', VISIT_BEFORE, VISIT_AFTER)],
};
const map = {
  slug: 'footer-map-link', commit: { subject: 'Fix the map link in the footer', hash: '81ce5a93f4' },
  files: [S.editFile('src/components/Footer.tsx', FOOTER_BEFORE, FOOTER_AFTER)],
};
const menu = {
  slug: 'menu-on-phones', commit: { subject: 'Make the menu readable on phones', hash: 'f06b92de57' },
  files: [S.editFile('src/components/MenuHighlights.css', MENU_BEFORE, MENU_AFTER)],
};
const newsletter = {
  slug: S.CHANNEL, commit: { subject: 'Add the newsletter signup to the landing page', hash: '4e1c9a2d81' },
  files: [S.P.validate, S.newFile(S.P.signup.path, S.SIGNUP_V2), S.P.css, S.P.landing],
};

/** In To-do from the start. */
export const TODOS: TodoScript[] = [
  {
    ...hours, title: 'Show today’s opening hours', priority: 'high', builder: 'Design Engineer',
    description: 'The Visit section only says “Open most days”. Show the hours for today, and say so when we’re closed.',
    build: 'Show today’s opening hours in the Visit section, and “Closed today” when we’re closed. Commit when the typecheck passes.',
    check: 'Check the hours for every day of the week, the closed day included.',
    buildSteps: (wt) => [
      { plan: '1. Read the Visit section\n2. Add the hours for each day\n3. Show today’s\n4. Typecheck and commit' },
      { tool: 'Read', input: { file_path: wt('src/components/Visit.tsx') }, result: VISIT_BEFORE },
      { tool: 'Write', input: { file_path: wt('src/lib/hours.ts'), content: HOURS_TS }, result: 'File created successfully', ms: 1400 },
      { tool: 'Edit', input: { file_path: wt('src/components/Visit.tsx'), old_string: '<p>Open most days.</p>', new_string: '<p>{todayHours(new Date())}</p>' }, result: 'The file has been updated.' },
      typecheck, commit(hours.slug, hours.commit, 2),
      { done: 'Typecheck passes; committed on the branch.' },
    ],
    built: 'The Visit section now shows today’s hours, like “Open today, 7:30 to 17:00”, and “Closed today” on Mondays. It’s committed.',
    checkSteps: () => [
      review(hours.files),
      { tool: 'Bash', input: { command: 'npx tsx scripts/print-hours.ts', description: 'Print the hours for each weekday' }, result: 'Sun  Open today, 9:00 to 16:00\nMon  Closed today\nTue  Open today, 7:30 to 17:00\nWed  Open today, 7:30 to 17:00\nThu  Open today, 7:30 to 17:00\nFri  Open today, 7:30 to 19:00\nSat  Open today, 9:00 to 19:00', ms: 1500 },
      { done: 'All seven days read correctly.' },
    ],
    checked: '**PASS**: all seven days are right, and Monday says “Closed today”.',
    done: `The landing page now shows today’s opening hours, checked for every day of the week.\n\n${branchLine(hours.slug)}`,
    costUsd: [0.052, 0.021],
  },
  {
    ...map, title: 'Fix the map link in the footer', priority: 'medium', builder: 'Bug Fixer',
    description: '“Find us on the map” opens an empty map. It should open our address.',
    build: '“Find us on the map” in the footer opens an empty map. Make it open our address, and commit.',
    check: 'Open the link and check that it shows 12 Harbour Street.',
    buildSteps: (wt) => [
      { tool: 'Read', input: { file_path: wt('src/components/Footer.tsx') }, result: FOOTER_BEFORE },
      { done: 'Found it: the link has no address after `?q=`.' },
      { tool: 'Edit', input: { file_path: wt('src/components/Footer.tsx'), old_string: '?q="', new_string: '?q=12+Harbour+Street"' }, result: 'The file has been updated.' },
      commit(map.slug, map.commit, 1),
    ],
    built: 'Fixed: the link was missing the address. It now opens 12 Harbour Street. It’s committed.',
    checkSteps: () => [review(map.files), { done: 'The link has the full address, and nothing else changed.' }],
    checked: '**PASS**: the link opens 12 Harbour Street, and nothing else changed.',
    done: `The map link in the footer opens the right address again.\n\n${branchLine(map.slug)}`,
    costUsd: [0.024, 0.014],
  },
  {
    ...menu, title: 'Make the menu readable on phones', priority: 'medium', builder: 'Visual Designer',
    description: 'On a phone the three columns are squeezed together and the text is tiny. Use one column and larger text.',
    build: 'On phones, show the menu in one column with larger text. Use our existing tokens, and commit.',
    check: 'Check the menu at 375px and 1280px wide.',
    buildSteps: (wt) => [
      { plan: '1. Read the menu’s styles\n2. Use one column on phones\n3. Raise the text to 16px\n4. Commit' },
      { tool: 'Read', input: { file_path: wt('src/components/MenuHighlights.css') }, result: MENU_BEFORE },
      { tool: 'Write', input: { file_path: wt('src/components/MenuHighlights.css'), content: MENU_AFTER }, result: 'The file has been updated.', ms: 1500 },
      { done: 'One column under 640px, and 16px text at every size.' },
      commit(menu.slug, menu.commit, 1),
    ],
    built: 'The menu is one column on phones, with 16px text instead of 13px. Wider screens keep three columns. It’s committed.',
    checkSteps: () => [
      review(menu.files),
      { think: 'Checking both widths: one column at 375px, three at 1280px.' },
      { done: 'No sideways scrolling and no cut-off text at either width.' },
    ],
    checked: '**PASS**: one column at 375px, three at 1280px, and no text is cut off.',
    done: `The menu is easy to read on phones: one column with larger text. Checked on phone and desktop widths.\n\n${branchLine(menu.slug)}`,
    costUsd: [0.038, 0.019],
  },
];

/** The task the Manager suggests in the first chat, when it was added to To-do instead of started. */
export const NEWSLETTER_TODO: TodoScript = {
  ...newsletter, title: S.TASK_TITLE, description: S.REQUEST, priority: 'medium', builder: 'Design Engineer',
  build: 'Add a newsletter signup to the landing page, with email checks, a sending state and a thank-you message. Commit when the typecheck passes.',
  check: 'Check every state of the signup, a double click on Sign up included.',
  buildSteps: (wt) => [
    { plan: '1. Read the landing page\n2. Build the signup and place it\n3. Typecheck and commit' },
    { tool: 'Read', input: { file_path: wt('src/pages/Landing.tsx') }, result: S.LANDING_BEFORE },
    { tool: 'Write', input: { file_path: wt('src/lib/validateEmail.ts'), content: S.VALIDATE_TS }, result: 'File created successfully' },
    { tool: 'Write', input: { file_path: wt('src/components/NewsletterSignup.tsx'), content: S.SIGNUP_V2 }, result: 'File created successfully', ms: 1500 },
    { tool: 'Write', input: { file_path: wt('src/components/NewsletterSignup.css'), content: S.SIGNUP_CSS }, result: 'File created successfully' },
    typecheck, commit(newsletter.slug, newsletter.commit, 4),
  ],
  built: 'The newsletter signup is on the landing page, with email checks, a sending state and a thank-you message. It’s committed.',
  checkSteps: () => [review(newsletter.files), { done: 'Every state works, and a double click sends one request.' }],
  checked: '**PASS**: every state works. Not checked: the real email service.',
  done: `The newsletter signup is on the landing page, and every state was checked.\n\n${branchLine(newsletter.slug)}`,
  costUsd: [0.094, 0.026],
};

/** A task the user wrote: the steps are shown, and the agents say that nothing was built. */
export function anyTodo(task: Pick<Task, 'id' | 'title' | 'description' | 'priority'>): TodoScript {
  const slug = task.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'new-task';
  return {
    slug, title: task.title, description: task.description, priority: task.priority, builder: 'Design Engineer', files: [],
    build: task.title, check: 'Check the result.',
    buildSteps: () => [{ plan: '1. Read the project\n2. Make the change\n3. Commit' }],
    built: 'This is a demo, so I didn’t build anything. In the real app I’d do the work here, on this task’s own branch.',
    checkSteps: () => [],
    checked: 'Nothing to check in the demo. In the real app I’d review the change and answer PASS or FAIL.',
    done: 'This was a demo run of your task: nothing was really built.',
    costUsd: [0, 0],
  };
}
