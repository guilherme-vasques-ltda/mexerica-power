// How a project's Trabalhos are grouped beside its Bot's chat (MEP-1974). Only what the app knows is
// said: work that was sent without an answer, or that is in a queue, has no signal here, so neither
// is a group.
import { t } from '../../../i18n/index.ts'

import type { AreaTask } from '../model.ts'

export type WorkGroup = 'waiting' | 'failed' | 'working' | 'review' | 'stopped' | 'ready'

export const WORK_GROUPS: WorkGroup[] = [
  'waiting',
  'failed',
  'working',
  'review',
  'stopped',
  'ready',
]

export const workGroupLabel = (group: WorkGroup) =>
  ({
    waiting: t('Waiting for you|task'),
    failed: t('Something went wrong|task'),
    working: t('Doing'),
    review: t('To review'),
    stopped: t('Stopped|task'),
    ready: t('Done|task'),
  })[group]

/**
 * An answer that ended is not yet checked by anyone: it is ready only once the person marks it done.
 * What waits for them or is going on says so whatever they marked before.
 */
export function workGroupOf(task: AreaTask): WorkGroup {
  if (task.state === 'waiting' || task.state === 'working') return task.state
  if (task.lifecycle?.settledAt) return 'ready'
  if (task.lifecycle?.snoozedUntil) return 'stopped'
  if (task.state === 'failed') return 'failed'
  if (task.state !== 'done') return 'stopped'

  return 'review'
}

/** Why a Trabalho sits where it does, when its group's name does not already say it. */
export function workReason(task: AreaTask): string {
  const group = workGroupOf(task)

  if (group === 'review') return t('Finished its part. You check it.')
  if (group === 'stopped' && task.lifecycle?.snoozedUntil) return t('Snoozed')
  if (task.state === 'failed' && group !== 'failed') return t('Something went wrong|task')
  if (group === 'waiting' && task.waitingFor)
    return {
      question: t('Answer question'),
      'sign-in': t('Sign in|task'),
      approval: t('Review approval'),
    }[task.waitingFor]

  return ''
}

const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The Trabalhos that match, in their groups, the latest first; empty groups stay out. */
export function groupWork(tasks: AreaTask[], search: string, only: WorkGroup | 'all') {
  const words = folded(search).split(/\s+/u).filter(Boolean)
  const matching = tasks.filter((task) => {
    const text = folded(`${task.title} ${task.who}`)

    return words.every((word) => text.includes(word))
  })

  return WORK_GROUPS.filter((group) => only === 'all' || only === group).flatMap((group) => {
    const items = matching
      .filter((task) => workGroupOf(task) === group)
      .toSorted((a, b) => (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? ''))

    return items.length ? [{ group, items }] : []
  })
}
