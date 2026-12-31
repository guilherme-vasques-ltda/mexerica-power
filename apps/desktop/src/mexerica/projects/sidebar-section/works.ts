import { t } from '../../../i18n'
import { workGroupOf } from '../../projects-area/home/work'

import type { AreaTask } from '../../projects-area/model'
import type { WorkStatus } from '../../work-tree/workStatus'
import type { ServerProject } from '../contract'

export const LIVE_WORKS_LIMIT = 4

type LiveState = 'waiting' | 'failed' | 'working'

const RANK: Record<LiveState, number> = { waiting: 0, failed: 1, working: 2 }

/** Only the groups that still need the person's eye: done, settled and snoozed work stays out. */
function liveGroupOf(task: AreaTask): LiveState | null {
  const group = workGroupOf(task)

  return group === 'waiting' || group === 'failed' || group === 'working' ? group : null
}

/** The sidebar uses the same words and icons as the work tree. */
export function workStatusOf(task: AreaTask): WorkStatus {
  switch (task.state) {
    case 'waiting':
      return 'waiting'
    case 'failed':
      return 'failed'
    case 'working':
      return 'running'
    case 'stopped':
      return 'paused'
    case 'done':
      return 'done'
  }
}

/** Trabalhos still in play, in the order they matter: waiting, failed, running; newest first. */
export function liveWorks(tasks: readonly AreaTask[]): AreaTask[] {
  return tasks
    .filter((task) => liveGroupOf(task) !== null)
    .toSorted(
      (a, b) =>
        RANK[liveGroupOf(a)!] - RANK[liveGroupOf(b)!] ||
        (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? ''),
    )
}

export type ProjectSignal =
  { kind: 'waiting' | 'failed' | 'running'; count: number } | { kind: 'visibility' }

/** One signal per project, the most urgent: waiting, failed, running, then who sees it. */
export function projectSignal(tasks: readonly AreaTask[]): ProjectSignal {
  const groups = tasks.map(liveGroupOf)
  const waiting = groups.filter((group) => group === 'waiting').length

  if (waiting > 0) return { kind: 'waiting', count: waiting }
  const failed = groups.filter((group) => group === 'failed').length

  if (failed > 0) return { kind: 'failed', count: failed }
  const running = groups.filter((group) => group === 'working').length

  return running > 0 ? { kind: 'running', count: running } : { kind: 'visibility' }
}

/** Who sees the project, in the product's words. */
export function visibilityLabel(visibility: ServerProject['visibility']) {
  if (visibility === 'private') return t('Only me')
  if (visibility === 'members') return t('People chosen')

  return t('Everyone in the team')
}

export function signalText(signal: ProjectSignal, project: Pick<ServerProject, 'visibility'>) {
  if (signal.kind === 'waiting')
    return signal.count === 1
      ? t('1 waiting for you|project')
      : t('{n} waiting for you|project', { n: signal.count })
  if (signal.kind === 'failed')
    return signal.count === 1 ? t('1 failed') : t('{count} failed', { count: signal.count })
  if (signal.kind === 'running') return t('{count} running', { count: signal.count })

  return visibilityLabel(project.visibility)
}

export const signalTone = (signal: ProjectSignal) =>
  signal.kind === 'waiting'
    ? 'text-status-attention font-semibold'
    : signal.kind === 'failed'
      ? 'text-status-danger font-semibold'
      : 'text-secondary'
