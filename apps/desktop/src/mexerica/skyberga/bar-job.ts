// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The request in several steps, in the words of the bar: what is still to do and how it ended.
import { sky } from './copy.ts'
import { actionText, outcomeText } from './step-result-text.ts'

import type { BarGoal, BarJob, BarUpdate } from '../../../../../packages/skyberga/src/bar.ts'
import type { SessionSnapshot } from './bridge.ts'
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

/** A field cut while being typed is one more thing to check, until the person closes it. */
export const goalsOf = ({ goals, half }: BarJob): BarGoal[] =>
  half ? [{ action: 'type', outcome: 'uncertain' }, ...goals] : goals

/** Something may have gone out, or was not done, without the person knowing. */
export const unsure = ({ outcome }: Pick<BarGoal, 'outcome'>) =>
  outcome === 'uncertain' || outcome === 'noNotice'

/**
 * How each send, save or deletion ended, with what the person has to check first. A confirmation is
 * only what the record has as proof.
 */
export function jobEnd(
  { job, step }: BarUpdate,
  language: SkyLanguage,
  state: SessionSnapshot['state'] | undefined,
  kept: readonly BarGoal[] = [],
  ending: boolean,
) {
  const active = state !== undefined && state !== 'stopped' && !ending
  const current = active && job?.over ? job : null
  const full = state === 'idle' && !step && !ending
  const goals = current ? goalsOf(current) : []
  const ended = (active ? [...kept, ...(full ? goals : goals.filter(unsure))] : [])
    .flatMap(({ action, outcome }) => (outcome === 'waiting' ? [] : [{ action, outcome }]))
    .sort((a, b) => Number(unsure(b)) - Number(unsure(a)))
  const results: BarResult[] = counted(
    ended,
    ({ action, outcome }) =>
      `${sky(actionText[action], undefined, language)} · ${sky(outcomeText[outcome], undefined, language)}`,
  ).map(({ text, item }) => ({ text, outcome: item.outcome }))

  // A field left half written is for the person to check, like what only they may do.
  const half = [...kept, ...goals].some(({ action }) => action === 'type')
  const theirs = half
    ? 'I couldn’t confirm what happened. I won’t repeat the steps.'
    : 'This screen is protected. Do this part yourself, then ask me for the rest.'

  return {
    yours: full && (half || current?.yours) ? sky(theirs, undefined, language) : null,
    results,
    toClose: (full && current?.yours === true) || ended.some(unsure),
    replacesDetail: full && goals.length > 0,
  }
}
