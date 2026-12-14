import type { TodoBarInfo } from 'shared';

/** The bar's line after "TODO ·". */
export function todoBarText({ open, run }: TodoBarInfo): string {
  if (!run) return `${open} open`;
  const count = `${run.done} of ${run.total} done`;
  const now = { preparing: 'getting ready', building: `${run.working} working`, merging: 'putting it together', stopping: 'stopping…', interrupted: 'interrupted when the app restarted', elsewhere: 'running on your other laptop' }[run.state];
  return [count, now, ...(open ? [`${open} waiting for the next Start`] : [])].join(' · ');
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
