// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The Projects area (MEP-620): Project → Group → Task, from the tasks opened here and, when the
// person linked one, the conversations of a Capy project. One task, one state, one action.
import { t } from '../../i18n/index.ts'

import { runtimeHasProjectTools } from './deliverables/summary.ts'

import type { ConversationLifecycle } from '../conversation-lifecycle/contract'
import type { Plan, ExternalThread } from '../plugins/contract'
import type { ProjectArea } from '../projects/area-contract.ts'

export type TaskState = 'waiting' | 'working' | 'done' | 'stopped' | 'failed'

/** What a task here waits for: only the kind, never the question or what it would run. */
export type WaitingFor = 'question' | 'sign-in' | 'approval'

export type AreaTask = {
  ref: string
  title: string
  state: TaskState
  /** Who does the work, by name: the person's Bot, its captain in a service, else the agent. */
  who: string
  /** The Mexerica Bot the task belongs to, shown with its face. */
  bot?: { id: string; avatar?: string; avatarBackground?: string }
  /** The agent that runs it (Claude Code, Codex…), a detail beside the Bot. */
  runtime?: string
  lastActivityAt: string | null
  source: 'native' | 'capy'
  /** The person started it: they may instruct or stop it from here. */
  own?: boolean
  sessionId?: string
  /** The agent's provider id; the included AI has no project tools. */
  agentRuntime?: string
  /** The server project the conversation belongs to; absent outside a project. */
  projectId?: string
  /** A native task waiting for one known kind of thing; absent when unknown or several. */
  waitingFor?: WaitingFor
  /** Per-viewer lifecycle of a native task; absent from an older server. */
  lifecycle?: ConversationLifecycle
  canArchive?: boolean
  connectionId?: string
  threadId?: string
}

export type AreaGroupView = {
  /** null for "Soltas": tasks in no group. */
  id: string | null
  name: string
  tasks: AreaTask[]
}

/** Most urgent first: the order of the states everywhere, and of the counts. */
export const STATE_ORDER: TaskState[] = ['waiting', 'working', 'done', 'stopped', 'failed']

export const stateLabel = (state: TaskState) =>
  ({
    waiting: t('Waiting for you|task'),
    working: t('Doing'),
    done: t('Done|task'),
    stopped: t('Stopped|task'),
    failed: t('Something went wrong|task'),
  })[state]

/** The one action of a task in each state. */
export const actionLabel = (state: TaskState) =>
  ({
    waiting: t('Reply'),
    working: t('View'),
    done: t('View result'),
    stopped: t('View'),
    failed: t('Review|task'),
  })[state]

/** The button on a card: what to do in the conversation when one known thing waits. */
export function cardActionLabel(task: AreaTask): string {
  if (task.state !== 'waiting' || task.source !== 'native' || !task.waitingFor)
    return actionLabel(task.state)

  return {
    question: t('Answer question'),
    'sign-in': t('Sign in|task'),
    approval: t('Review approval'),
  }[task.waitingFor]
}

/** The one kind a task waits for; several at once say nothing more than "Reply". */
export function waitingFor(asks: Record<WaitingFor, boolean>): WaitingFor | undefined {
  const kinds = (Object.keys(asks) as WaitingFor[]).filter((kind) => asks[kind])

  return kinds.length === 1 ? kinds[0] : undefined
}

export type NativeSignals = {
  waiting: boolean
  working: boolean
  failed: boolean
  interrupted: boolean
}

/** A task here: someone must act, then a failure, then work going on, a stop, else it is done. */
export function nativeState(signals: NativeSignals): TaskState {
  if (signals.waiting) return 'waiting'
  if (signals.failed) return 'failed'
  if (signals.working) return 'working'
  if (signals.interrupted) return 'stopped'

  return 'done'
}

/**
 * A Capy conversation. Only an explicit question waits for the person; a conversation waiting on
 * CI or a helper is still at work; one that has answered and stopped is not called done.
 */
export function externalState(thread: Pick<ExternalThread, 'status' | 'needsYou'>): TaskState {
  if (thread.needsYou) return 'waiting'
  if (thread.status === 'failed') return 'failed'
  if (thread.status === 'working' || thread.status === 'waiting') return 'working'

  return 'stopped'
}

export const externalRef = (connectionId: string, threadId: string) =>
  `capy:${connectionId}:${threadId}`

export function externalTask(connectionId: string, thread: ExternalThread): AreaTask {
  return {
    ref: externalRef(connectionId, thread.id),
    title: thread.title || t('Untitled task'),
    state: externalState(thread),
    who: thread.captain ?? 'Capy',
    runtime: 'Capy',
    lastActivityAt: thread.lastActivityAt,
    source: 'capy',
    connectionId,
    threadId: thread.id,
  }
}

const byUrgency = (a: AreaTask, b: AreaTask) =>
  STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
  (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? '')

/** The person's groups in their order, then "Soltas" for the rest; a task sits in one place. */
export function groupTasks(tasks: AreaTask[], area: ProjectArea): AreaGroupView[] {
  const placed = new Map(area.placements.map((p) => [p.ref, p.groupId]))
  const groups: AreaGroupView[] = area.groups.map((group) => ({
    id: group.id,
    name: group.name,
    tasks: tasks.filter((task) => placed.get(task.ref) === group.id).toSorted(byUrgency),
  }))
  const known = new Set(area.groups.map((group) => group.id))
  const loose = tasks.filter((task) => !known.has(placed.get(task.ref) ?? '')).toSorted(byUrgency)

  return [...groups, { id: null, name: t('Loose'), tasks: loose }]
}

export type StateCounts = Record<TaskState, number>

export function countStates(tasks: AreaTask[]): StateCounts {
  const counts: StateCounts = { waiting: 0, working: 0, done: 0, stopped: 0, failed: 0 }

  for (const task of tasks) counts[task.state]++

  return counts
}

/** "há 3 min": how long ago, in the app's language; nothing when the service did not say. */
export function sinceLabel(iso: string | null, now = Date.now()): string {
  const at = iso ? Date.parse(iso) : Number.NaN

  if (Number.isNaN(at)) return ''
  const minutes = Math.max(0, Math.round((now - at) / 60_000))

  if (minutes < 1) return t('now')
  if (minutes < 60) return t('{count} min ago', { count: minutes })
  const hours = Math.round(minutes / 60)

  if (hours < 24) return t('{count} h ago', { count: hours })

  return t('{count} d ago', { count: Math.round(hours / 24) })
}

/** The conversations whose Bot may be asked for, and whose guide may be shown with, a delivery summary. */
export function deliverySummarySession(task: AreaTask, projectId: string): string | null {
  if (task.source !== 'native' || task.state !== 'done') return null
  if (!task.sessionId || task.projectId !== projectId) return null
  if (!runtimeHasProjectTools(task.agentRuntime)) return null

  return task.sessionId
}

/** The plans of the person's Bots that sent work to this conversation, newest first. */
export function plansFor(plans: Plan[], connectionId: string, threadId: string): Plan[] {
  return plans
    .filter(
      (plan) =>
        plan.state !== 'cancelled' &&
        plan.steps.some(
          (step) => step.destination === connectionId && step.remote?.id === threadId,
        ),
    )
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 3)
}
