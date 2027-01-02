import { runtimeTurnActive } from '../../lib/runtimeExecution.ts'

import { planEntry, PLAN_ITEM_LIMIT, planIsPartial, planProgress } from './plan.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'
import type { PlanItem, StepCheck } from './plan.ts'

/** A conversation's last checklist as the server read it, for the Work section. */
export type WorkPlan = {
  running: boolean
  items: readonly PlanItem[]
  partial?: true
  /** How many calls the running turn made so far. */
  actions?: number
  /** The stored answer that holds the list; a running turn has none yet. */
  message?: { id: string; index: number }
  /** The list belongs to an earlier answer than the last turn's. */
  earlier: boolean
}

function readCheck(value: unknown): StepCheck | null {
  const { kind, at } = (value ?? {}) as Record<string, unknown>

  return (kind === 'command' || kind === 'file') && typeof at === 'number' ? { kind, at } : null
}

/**
 * The steps, each with the check the server gave it. Only this read carries checks: a list in a
 * message is the agent's own writing, where anything may be claimed.
 */
function workItems(steps: unknown[]): PlanItem[] | null {
  const items: PlanItem[] = []

  for (const step of steps.slice(0, PLAN_ITEM_LIMIT)) {
    const item = planEntry(step)

    if (!item) return null
    if (item === 'blank') continue
    const check = readCheck((step as { checked?: unknown }).checked)

    items.push(check && item.status === 'completed' ? { ...item, checked: check } : item)
  }

  return items
}

/** Null for a conversation without a list and for anything that cannot be read as one. */
export function readWorkPlan(value: unknown): WorkPlan | null {
  const plan = (value as { plan?: unknown } | null | undefined)?.plan

  if (!plan || typeof plan !== 'object') return null
  const {
    running,
    steps,
    actions,
    message,
    earlier,
    partial: inputPartial,
  } = plan as Record<string, unknown>

  if (!Array.isArray(steps)) return null
  const items = workItems(steps)
  const partial = planIsPartial(inputPartial, steps.length, true)
  const { id, index } = (message ?? {}) as { id?: unknown; index?: unknown }

  if (!items) return null

  return {
    running: running === true,
    items,
    ...(partial ? { partial } : {}),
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
  partial?: true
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
function shownPlan(plan: WorkPlan | null, running: boolean): WorkPlan | null {
  return plan && (!running || (!plan.earlier && plan.running)) ? plan : null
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
  const shown = shownPlan(plan, running)
  const own = shown?.items ?? []
  const progress = planProgress(own, shown?.partial)

  if (progress.total === 0 && !running && !progress.partial) return null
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
    ...(progress.partial ? { partial: progress.partial } : {}),
    earlier: !running && plan?.earlier === true,
    ...(actions ? { actions } : {}),
  }
}
