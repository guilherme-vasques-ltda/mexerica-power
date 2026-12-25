// MEP-1783: what a run of an automation that opens one job per item is told.
import { MAX_JOBS_PER_RUN } from './item'
import { CHECK_ITEMS_TOOL } from './tool-name'

export function itemJobsBlock(runs: readonly { triggerId: string }[]): string {
  const several = runs.length > 1

  return [
    '<nuphos_item_jobs>',
    '- The owner set this automation to open one job for each item it handles (a client, an order, a pull request) and not to repeat what it already handled.',
    ...(several
      ? [
          `- ${String(runs.length)} automations run in this turn. Handle their items apart and pass \`automation\` in each call: ${runs.map(({ triggerId }) => triggerId).join(', ')}, in the order of their messages.`,
        ]
      : []),
    `- Find the items the saved message asks for, then call \`${CHECK_ITEMS_TOOL}\` once with all of them. The \`key\` is the item’s own id at the source, never its title; the \`version\` is what changes only when the item changes.`,
    '- For each item it lists under `open`, and only for those, call `create_thread` with that same `item` and a prompt with everything the job needs. Do not do the work of an item here, and do not open two jobs for one item.',
    `- A run opens up to ${String(MAX_JOBS_PER_RUN)} jobs. What is left waits for the next run on its own.`,
    '- End with one short line in the owner’s language with the `soFar` numbers of the last answer, like "3 new, 1 redone, 12 already handled", and say how many failed or were left, when any. Use those numbers, never your own count.',
    '- Items under `waitingForOwner` had a job that failed and may have done part of the work. Open nothing for them and do not do them another way: say how many there are, and that the owner can check the job and choose "Handle again" in the automation.',
    '- When there are no items, say so in one line and open nothing.',
    '- If `<nuphos_news_only>` is here too, a run where no item was new, redone, failed or left has no news: follow that block instead of ending with the line.',
    '</nuphos_item_jobs>',
  ].join('\n')
}
