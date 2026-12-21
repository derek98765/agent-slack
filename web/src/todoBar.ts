import type { TodoBarInfo } from 'shared';

/** The bar's two lines: what there is (`title`), and what Start does or how the run is going (`detail`). `project`: named
 *  when the page shows several. */
export function todoBarText({ open, run, maxLanes }: TodoBarInfo, project?: string): { title: string; detail: string } {
  const where = project ? ` in ${project}` : '';
  if (!run) {
    return {
      title: `${open} ${open === 1 ? 'task' : 'tasks'} ready to start${where}`,
      detail: open === 1 ? 'Your team builds it, and a second agent checks it.' : `Your team builds them ${maxLanes > 1 ? 'side by side' : 'one by one'}, and a second agent checks each one.`,
    };
  }
  const now = { preparing: 'Getting ready', building: `${run.working} working`, merging: 'Putting it together', stopping: 'Stopping…', interrupted: 'Interrupted when the app restarted', elsewhere: 'Running on your other laptop' }[run.state];
  return { title: `${run.done} of ${run.total} done${where}`, detail: [now, ...(open ? [`${open} waiting for the next Start`] : [])].join(' · ') };
}

/** What the confirm says before a run. The field under it is the cost limit. */
export function startBody({ maxLanes, cleanFirst, open }: TodoBarInfo): string {
  return [
    ...(cleanFirst ? ['The Manager tidies the list first: it merges items that ask for the same thing and puts related ones together.'] : []),
    maxLanes > 1 && open > 1
      ? `The Manager splits the work into up to ${Math.min(maxLanes, open)} parts that are built at the same time. Every item is checked by a second agent before it counts as done.`
      : `${maxLanes > 1 ? '' : 'This project has no Git, so the items are built one after another, right in its folder. '}Every item is checked by a second agent before it counts as done.`,
    'Items you add while it runs wait for the next Start.',
    'The most it may cost, in dollars. The run stops there; replies already under way can take it slightly over.',
  ].join('\n\n');
}
