// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The request in several steps, in the words of the bar: what is still to do and how it ended.
import { sky } from './copy.ts'
import { actionText, outcomeText } from './step-result-text.ts'

import type { BarGoal, BarJob } from '../../../../../packages/skyberga/src/bar.ts'
import type { SkyLanguage } from './copy.ts'

export type BarResult = { text: string; outcome: Exclude<BarGoal['outcome'], 'waiting'> }

/** Equal ones become one, with how many. */
function counted<T>(items: readonly T[], textOf: (item: T) => string) {
  const groups = new Map<string, { item: T; count: number }>()

  for (const item of items) {
    const text = textOf(item)

    groups.set(text, { item, count: (groups.get(text)?.count ?? 0) + 1 })
  }

  return [...groups].map(([text, { item, count }]) => ({
    item,
    text: count > 1 ? `${text} × ${count}` : text,
  }))
}

/** What was not done yet, for a pause. Null when nothing is known to be left. */
export function jobLeft(job: BarJob | null, language: SkyLanguage): string | null {
  if (!job || job.over) return null
  const left = counted(
    job.goals.filter(({ outcome }) => outcome === 'waiting'),
    ({ action }) => sky(actionText[action], undefined, language),
  )

  return left.length
    ? sky('Still to do: {list}', { list: left.map(({ text }) => text).join(' · ') }, language)
    : null
}

/** How each send, save or deletion ended. A confirmation is only what the record has as proof. */
export function jobResults(job: BarJob | null, language: SkyLanguage): BarResult[] {
  if (!job?.over) return []
  const ended = job.goals.flatMap(({ action, outcome }) =>
    outcome === 'waiting' ? [] : [{ action, outcome }],
  )

  return counted(
    ended,
    ({ action, outcome }) =>
      `${sky(actionText[action], undefined, language)} · ${sky(outcomeText[outcome], undefined, language)}`,
  ).map(({ text, item }) => ({ text, outcome: item.outcome }))
}
