import { runtimeTurnActive } from '../../lib/runtimeExecution.ts'

import { normalizePlan, planProgress } from './plan.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'
import type { PlanItem } from './plan.ts'

/** A conversation's last checklist as the server read it, for the Work section. */
export type WorkPlan = {
  running: boolean
  items: PlanItem[]
  /** How many calls the running turn made so far. */
  actions?: number
  /** The stored answer that holds the list; a running turn has none yet. */
  message?: { id: string; index: number }
  /** The list belongs to an earlier answer than the last turn's. */
  earlier: boolean
}

/** Null for a conversation without a list and for anything that cannot be read as one. */
export function readWorkPlan(value: unknown): WorkPlan | null {
  const plan = (value as { plan?: unknown } | null | undefined)?.plan

  if (!plan || typeof plan !== 'object') return null
  const { running, steps, actions, message, earlier } = plan as Record<string, unknown>
  const items = normalizePlan({ todos: steps })
  const { id, index } = (message ?? {}) as { id?: unknown; index?: unknown }

  if (!items) return null

  return {
    running: running === true,
    items,
    earlier: earlier === true,
    ...(typeof actions === 'number' ? { actions } : {}),
    ...(typeof id === 'string' && typeof index === 'number' ? { message: { id, index } } : {}),
  }
}

export type WorkState = 'working' | 'waiting' | 'paused' | 'completed'

export type WorkView = {
  state: WorkState
  /** Finished steps, then the ones the agent skipped, which do not count. */
  done: PlanItem[]
  doneCount: number
  now: PlanItem[]
  next: PlanItem[]
  total: number
  /** Set while a turn runs without a list of its own: what it did so far. */
  actions?: number
  earlier: boolean
}

const doing = (item: PlanItem) => item.status === 'in_progress'

function stateOf(running: boolean, finished: boolean, asking: boolean): WorkState {
  if (running) return asking ? 'waiting' : 'working'

  return finished ? 'completed' : 'paused'
}

/** The steps this moment is about: none while a turn that wrote no list runs. */
function stepsShown(plan: WorkPlan | null, running: boolean): PlanItem[] {
  if (!plan || (running && (plan.earlier || !plan.running))) return []

  return plan.items
}

/**
 * What the Work section shows, or null with nothing to say. Only a running turn has a "now": a
 * step the agent left in progress when its turn ended is still to do. A turn that wrote no list
 * shows how far it got rather than an earlier answer's steps as if they were its own.
 */
export function workView(
  plan: WorkPlan | null,
  runtimeState: RuntimeExecution | undefined,
): WorkView | null {
  const running = plan?.running === true || runtimeTurnActive(runtimeState)
  const own = stepsShown(plan, running)
  const progress = planProgress(own)

  if (progress.total === 0 && !running) return null
  const asking = Boolean(runtimeState?.requests?.length)
  const actions = running && progress.total === 0 && plan?.running ? plan.actions : undefined

  return {
    state: stateOf(running, progress.finished, asking),
    done: [
      ...own.filter((item) => item.status === 'completed'),
      ...own.filter((item) => item.status === 'dropped'),
    ],
    doneCount: progress.done,
    now: running ? own.filter(doing) : [],
    next: own.filter((item) => item.status === 'pending' || (!running && doing(item))),
    total: progress.total,
    earlier: !running && plan?.earlier === true,
    ...(actions ? { actions } : {}),
  }
}
