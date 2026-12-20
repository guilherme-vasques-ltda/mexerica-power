// The actions update_box takes, the driver method behind each, and which of them cannot be undone.
// stop, start and delete are the ones every Box has; the rest run only where the driver (or the
// instabox path) declares them.
import type { BoxDriver, BoxDriverAction } from './types'

export const BOX_TOOL_ACTIONS = [
  'stop',
  'start',
  'delete',
  'snapshot',
  'list_snapshots',
  'delete_snapshot',
  'restore',
  'resize',
  'extend',
  'fork',
  'expose_port',
] as const

export type BoxToolAction = (typeof BOX_TOOL_ACTIONS)[number]

/** Lose a machine, a disk or a snapshot for good: each asks the person first (A1). */
export const DESTRUCTIVE_BOX_ACTIONS = ['delete', 'delete_snapshot', 'restore'] as const

export type DestructiveBoxAction = (typeof DESTRUCTIVE_BOX_ACTIONS)[number]

export const isDestructiveBoxAction = (action: unknown): action is DestructiveBoxAction =>
  (DESTRUCTIVE_BOX_ACTIONS as readonly unknown[]).includes(action)

/** Order a machine or make it cost more, so they pass the account's limit first (E0b). */
export const SPENDING_BOX_ACTIONS = ['resize', 'extend', 'fork'] as const

export const isSpendingBoxAction = (action: BoxToolAction) =>
  (SPENDING_BOX_ACTIONS as readonly string[]).includes(action)

export const DRIVER_METHOD = {
  pause: 'pause',
  resume: 'resume',
  snapshot: 'snapshot',
  list_snapshots: 'listSnapshots',
  delete_snapshot: 'deleteSnapshot',
  restore: 'restore',
  resize: 'resize',
  extend: 'extend',
  fork: 'fork',
  expose_port: 'exposePort',
} as const satisfies Record<BoxDriverAction, keyof BoxDriver>

export const DRIVER_ACTIONS = Object.keys(DRIVER_METHOD) as BoxDriverAction[]

/** The driver action a tool action runs; delete is every driver's, so it has none. */
export function driverActionOf(action: BoxToolAction): BoxDriverAction | undefined {
  if (action === 'stop') return 'pause'
  if (action === 'start') return 'resume'
  if (action === 'delete') return undefined

  return action
}

export const declaredActions = (driver: BoxDriver): BoxDriverAction[] =>
  DRIVER_ACTIONS.filter((action) => driver[DRIVER_METHOD[action]])
