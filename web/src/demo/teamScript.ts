/** What the team demo (/team-demo.html) shows: one request in a work channel, and everything the Manager and the three
 *  starter agents do with it. All of it is scripted: nothing here reaches an agent or a model. */

export const PROJECT = { name: 'Demo Project', path: '/Users/you/Projects/demo-project' };
export const BRANCH = 'chat/newsletter-signup';
/** Where the round works: a worktree of the project it runs in. */
export const worktreeOf = (projectPath: string) => `${projectPath}/.worktrees/newsletter-signup`;
export const CHANNEL = 'newsletter-signup';
export const TASK_TITLE = 'Newsletter signup on the landing page';

export const REQUEST = 'Add a newsletter signup to the landing page: an email field with validation, a sending state and a thank-you message. Keep it on brand.';

// ---------------------------------------------------------------------------------------------------------------------
// The files, as the agents leave them.

export const FLOW_DOC = `# Newsletter signup: flow and states

Where: on the landing page, between Menu highlights and the footer.

## States
1. **Empty**: title, one line on what readers get, an email field and a Sign up button.
2. **Typing**: no checks while typing; an old error clears on the next keystroke.
3. **Invalid**: on submit only. Say what is wrong under the field:
   - empty: "Enter your email address."
   - malformed: "That email doesn’t look right. Check for typos."
4. **Sending**: the button reads "Signing up…" and can’t be pressed again.
5. **Success**: the form is replaced by "You’re on the list" and one line on what comes next.
6. **Failed**: keep the email, say "We couldn’t sign you up. Try again in a moment."

## Accessibility
- A visible label, not only a placeholder.
- Errors are linked to the field (aria-describedby) and announced.
- Enter submits; focus stays in the field on an error.
`;

export const STYLE_DOC = `# Newsletter signup: visual spec

Uses the existing tokens in src/styles/tokens.css. No new colors.

| Part | Token |
| --- | --- |
| Section background | --color-crema |
| Title | --font-display, 28/34, --color-espresso |
| Body | --font-body, 16/24, --color-roast-600 |
| Field | 48px tall, --radius-md, 1px --color-roast-200 border |
| Button | --color-espresso fill, --color-crema text, --radius-md |
| Error | --color-danger-600, 14/20, under the field |

- Section padding: --space-12 top and bottom, content max 560px, centered.
- Field and button sit in one row from 640px up, stacked below that.
- Focus ring: 2px --color-focus, 2px offset, on field and button.
- Contrast checked: espresso on crema 11.2:1, danger on crema 5.1:1 (both AA).
`;

export const VALIDATE_TS = `const EMAIL = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/;

/** Null when the address looks deliverable, else what to tell the reader. */
export function validateEmail(value: string): string | null {
  const email = value.trim();
  if (!email) return 'Enter your email address.';
  if (!EMAIL.test(email)) return 'That email doesn’t look right. Check for typos.';
  return null;
}
`;

const signup = (fixed: boolean) => `import { useState } from 'react';
import { subscribe } from '../lib/api';
import { validateEmail } from '../lib/validateEmail';
import './NewsletterSignup.css';

type State = 'idle' | 'sending' | 'done';

export function NewsletterSignup() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<State>('idle');

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
${fixed ? "    if (state === 'sending') return;\n" : ''}    const problem = validateEmail(email);
    setError(problem);
    if (problem) return;
    setState('sending');
    try {
      await subscribe(email.trim());
      setState('done');
    } catch {
      setError('We couldn’t sign you up. Try again in a moment.');
      setState('idle');
    }
  }

  if (state === 'done') {
    return (
      <section className="newsletter newsletter--done">
        <h2>You’re on the list</h2>
        <p>Watch your inbox for this week’s roast notes.</p>
      </section>
    );
  }

  return (
    <section className="newsletter" aria-labelledby="newsletter-title">
      <h2 id="newsletter-title">Fresh roasts, once a week</h2>
      <p>New beans, brew tips and early access to limited drops.</p>
      <form onSubmit={onSubmit} noValidate>
        <label htmlFor="newsletter-email">Email</label>
        <input id="newsletter-email" type="email" value={email} placeholder="you@example.com"
          onChange={(e) => { setEmail(e.target.value); setError(null); }}
          aria-invalid={!!error} aria-describedby={error ? 'newsletter-error' : undefined} />
        <button type="submit"${fixed ? " disabled={state === 'sending'}" : ''}>{state === 'sending' ? 'Signing up…' : 'Sign up'}</button>
        {error && <p id="newsletter-error" className="newsletter-error"${fixed ? ' role="alert"' : ''}>{error}</p>}
      </form>
    </section>
  );
}
`;
export const SIGNUP_V1 = signup(false);
export const SIGNUP_V2 = signup(true);

export const SIGNUP_CSS = `.newsletter {
  background: var(--color-crema);
  padding: var(--space-12) var(--space-6);
  text-align: center;
}
.newsletter > * { max-width: 560px; margin-inline: auto; }
.newsletter h2 { font: 700 28px/34px var(--font-display); color: var(--color-espresso); }
.newsletter p { font: 16px/24px var(--font-body); color: var(--color-roast-600); }

.newsletter form { display: grid; gap: var(--space-2); margin-top: var(--space-6); text-align: left; }
.newsletter label { font-weight: 700; }
.newsletter input {
  height: 48px; padding-inline: var(--space-4);
  border: 1px solid var(--color-roast-200); border-radius: var(--radius-md);
}
.newsletter button {
  height: 48px; padding-inline: var(--space-6); border-radius: var(--radius-md);
  background: var(--color-espresso); color: var(--color-crema); font-weight: 700;
}
.newsletter button:disabled { opacity: 0.6; cursor: progress; }
.newsletter :is(input, button):focus-visible { outline: 2px solid var(--color-focus); outline-offset: 2px; }
.newsletter-error { color: var(--color-danger-600); font-size: 14px; line-height: 20px; }

@media (min-width: 640px) {
  .newsletter form { grid-template-columns: 1fr auto; }
  .newsletter label, .newsletter-error { grid-column: 1 / -1; }
}
`;

export const TEST_TSX = `import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import * as api from '../lib/api';
import { NewsletterSignup } from './NewsletterSignup';

const field = () => screen.getByLabelText('Email');
const button = () => screen.getByRole('button', { name: /sign up/i });

describe('NewsletterSignup', () => {
  it('asks for an email when the field is empty', async () => {
    render(<NewsletterSignup />);
    await userEvent.click(button());
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your email address.');
  });

  it('rejects a malformed address', async () => {
    render(<NewsletterSignup />);
    await userEvent.type(field(), 'sam@coffee{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('doesn’t look right');
  });

  it('thanks the reader after signing up', async () => {
    vi.spyOn(api, 'subscribe').mockResolvedValue(undefined);
    render(<NewsletterSignup />);
    await userEvent.type(field(), 'sam@coffee.co{Enter}');
    expect(await screen.findByText('You’re on the list')).toBeInTheDocument();
  });

  it('sends one request on a double click', async () => {
    const sent = vi.spyOn(api, 'subscribe').mockReturnValue(new Promise(() => {}));
    render(<NewsletterSignup />);
    await userEvent.type(field(), 'sam@coffee.co');
    await userEvent.dblClick(button());
    expect(sent).toHaveBeenCalledTimes(1);
  });
});
`;

// ---------------------------------------------------------------------------------------------------------------------
// Patches, as git prints them.

export interface FileChange { path: string; patch: string; added: number; removed: number }

const lines = (text: string) => text.replace(/\n$/, '').split('\n');

export function newFile(path: string, content: string): FileChange {
  const body = lines(content);
  return {
    path, added: body.length, removed: 0,
    patch: `diff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${body.length} @@\n${body.map((l) => `+${l}`).join('\n')}\n`,
  };
}

/** A patch from two versions of a file, as git prints it: a line diff (longest common subsequence) cut into hunks
 *  with three lines of context. The demo's files are small, so the quadratic table is fine. */
export function editFile(path: string, before: string, after: string): FileChange {
  const a = lines(before);
  const b = lines(after);
  const common: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  }
  type Op = { t: ' ' | '-' | '+'; text: string; ai: number; bi: number };
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { ops.push({ t: ' ', text: a[i], ai: i++, bi: j++ }); }
    else if (i < a.length && (j === b.length || common[i + 1][j] >= common[i][j + 1])) { ops.push({ t: '-', text: a[i], ai: i++, bi: j }); }
    else { ops.push({ t: '+', text: b[j], ai: i, bi: j++ }); }
  }
  // Group changes whose context would touch into one hunk.
  const changedAt = ops.flatMap((op, k) => (op.t === ' ' ? [] : [k]));
  const hunks: [number, number][] = [];
  for (const k of changedAt) {
    const last = hunks.at(-1);
    if (last && k - last[1] <= 6) last[1] = k;
    else hunks.push([k, k]);
  }
  const body = hunks.map(([first, lastChange]) => {
    const from = Math.max(0, first - 3);
    const to = Math.min(ops.length, lastChange + 4);
    const part = ops.slice(from, to);
    const oldLen = part.filter((op) => op.t !== '+').length;
    const newLen = part.filter((op) => op.t !== '-').length;
    return `@@ -${part[0].ai + 1},${oldLen} +${part[0].bi + 1},${newLen} @@\n${part.map((op) => `${op.t}${op.text}`).join('\n')}\n`;
  }).join('');
  return {
    path, added: ops.filter((op) => op.t === '+').length, removed: ops.filter((op) => op.t === '-').length,
    patch: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${body}`,
  };
}

export const LANDING_BEFORE = `import { Hero } from '../components/Hero';
import { MenuHighlights } from '../components/MenuHighlights';
import { Visit } from '../components/Visit';
import { Footer } from '../components/Footer';

export default function Landing() {
  return (
    <main>
      <Hero />
      <MenuHighlights />
      <Visit />
      <Footer />
    </main>
  );
}
`;
export const LANDING_AFTER = `import { Hero } from '../components/Hero';
import { MenuHighlights } from '../components/MenuHighlights';
import { NewsletterSignup } from '../components/NewsletterSignup';
import { Visit } from '../components/Visit';
import { Footer } from '../components/Footer';

export default function Landing() {
  return (
    <main>
      <Hero />
      <MenuHighlights />
      <NewsletterSignup />
      <Visit />
      <Footer />
    </main>
  );
}
`;

export const P = {
  flow: newFile('docs/newsletter-flow.md', FLOW_DOC),
  style: newFile('docs/newsletter-style.md', STYLE_DOC),
  validate: newFile('src/lib/validateEmail.ts', VALIDATE_TS),
  signup: newFile('src/components/NewsletterSignup.tsx', SIGNUP_V1),
  css: newFile('src/components/NewsletterSignup.css', SIGNUP_CSS),
  landing: editFile('src/pages/Landing.tsx', LANDING_BEFORE, LANDING_AFTER),
  test: newFile('src/components/NewsletterSignup.test.tsx', TEST_TSX),
  fix: editFile('src/components/NewsletterSignup.tsx', SIGNUP_V1, SIGNUP_V2),
};

/** File contents by path, for the file cards and the viewer. */
export const CONTENTS: Record<string, string> = {
  'docs/newsletter-flow.md': FLOW_DOC,
  'docs/newsletter-style.md': STYLE_DOC,
  'src/lib/validateEmail.ts': VALIDATE_TS,
  'src/components/NewsletterSignup.css': SIGNUP_CSS,
  'src/pages/Landing.tsx': LANDING_AFTER,
  'src/components/NewsletterSignup.test.tsx': TEST_TSX,
};

// ---------------------------------------------------------------------------------------------------------------------
// What each agent says. Tool results are short, like a real terminal's.

export const OSCAR_ROUTE = `Design first, then build, then test.
@Design Engineer: Map the signup's flow and every state (empty, invalid, sending, success, failed) in \`docs/newsletter-flow.md\`, with the error copy.
@Visual Designer: Spec the section's look from our existing tokens in \`docs/newsletter-style.md\`, with contrast checked.
THEN
@Design Engineer: Build \`NewsletterSignup\` from both docs, with email validation, and place it on the landing page after Menu highlights. Commit when the typecheck passes.
THEN
@QA Reviewer: Write tests for every state, run them, and review the diff against both docs. List anything that fails.`;

export const OSCAR_FIX = `QA found 2 problems. Fix round 1 of 3:
@Design Engineer: Fix round 1: disable Sign up while sending so a double click sends one request, and give the error \`role="alert"\` so screen readers announce it. Commit.
THEN
@QA Reviewer: Fix round 1: re-run the tests and re-check those 2 problems.`;

export const OSCAR_DONE = `The newsletter signup is on the landing page, with email checks, a sending state and a thank-you message. QA passed after 1 fix round: 4 of 4 tests pass.

- **Not checked:** the real email service. The tests use a stub for \`subscribe()\`.
- **Branch:** \`${BRANCH}\` has 3 commits and is ready for you to review and push. Open **Code changes** to see the diff or merge it.`;

export const OSCAR_SAY = 'Newsletter signup built and tested: QA passed after 1 fix round. Ready for you to review.';

/** When the Design Engineer builds it alone. */
export const SOLO_DONE = `The newsletter signup is on the landing page, after Menu highlights. It checks the email on submit, locks the button while sending, and swaps the form for a thank-you on success. The typecheck passes and it’s committed.

- **Not checked:** I wrote no tests, and nobody else reviewed it.
- **Branch:** \`${BRANCH}\` has 1 commit. Open **Code changes** to see the diff or merge it.`;

export const SOLO_SAY = 'Newsletter signup built by Design Engineer: the typecheck passes, with no tests or QA. Ready for you to review.';

export const testFail = (worktree: string) => ` RUN  v3.2.4 ${worktree}

 ✗ src/components/NewsletterSignup.test.tsx > asks for an email when the field is empty
   TestingLibraryElementError: Unable to find an accessible element with the role "alert"
 ✗ src/components/NewsletterSignup.test.tsx > rejects a malformed address
   TestingLibraryElementError: Unable to find an accessible element with the role "alert"
 ✓ src/components/NewsletterSignup.test.tsx > thanks the reader after signing up
 ✗ src/components/NewsletterSignup.test.tsx > sends one request on a double click
   AssertionError: expected "subscribe" to be called 1 times, but got 2 times

 Test Files  1 failed (1)
      Tests  3 failed | 1 passed (4)
   Duration  1.84s`;

export const testPass = (worktree: string) => ` RUN  v3.2.4 ${worktree}

 ✓ src/components/NewsletterSignup.test.tsx > asks for an email when the field is empty
 ✓ src/components/NewsletterSignup.test.tsx > rejects a malformed address
 ✓ src/components/NewsletterSignup.test.tsx > thanks the reader after signing up
 ✓ src/components/NewsletterSignup.test.tsx > sends one request on a double click

 Test Files  1 passed (1)
      Tests  4 passed (4)
   Duration  1.62s`;
