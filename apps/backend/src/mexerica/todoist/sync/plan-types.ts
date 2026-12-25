import type { Values } from './fields'
import type { SyncField, SyncHeld, SyncPair } from './types'
import type { Item } from '../../personal-tasks/model'
import type { TodoistTask } from '../api'

/** What became of a paired task that is no longer among the project's open ones. */
export type Absent =
  { kind: 'completed'; task: TodoistTask } | { kind: 'deleted' } | { kind: 'moved' }

export type RoundInput = {
  listId: string
  items: Item[]
  /** The project's open tasks. */
  tasks: TodoistTask[]
  absent: Map<string, Absent>
  pairs: SyncPair[]
  zone: string
  now: number
}

export type RemoteOp =
  | { kind: 'create'; pair: SyncPair; values: Values }
  | { kind: 'update'; pair: SyncPair; values: Values; fields: SyncField[] }
  | { kind: 'complete'; pair: SyncPair; at: string }
  | { kind: 'reopen'; pair: SyncPair }

export type LocalOp =
  | { kind: 'create'; pair: SyncPair; values: Values }
  | { kind: 'update'; pair: SyncPair; values: Values; fields: SyncField[] }
  | { kind: 'complete'; pair: SyncPair }
  | { kind: 'reopen'; pair: SyncPair }

export type Round = {
  pairs: SyncPair[]
  remote: RemoteOp[]
  local: LocalOp[]
  held: SyncHeld[]
}
