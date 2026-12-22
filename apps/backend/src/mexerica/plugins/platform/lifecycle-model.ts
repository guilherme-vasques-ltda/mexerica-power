import type { secretsStatus } from './context'
import type { ActivityReason, ActivitySink } from './activity'
import type { ResourceTable } from './resources'
import type { InstanceKey, InstanceRow, pluginStore } from './store'
import type { PluginManifest } from '@mexerica/plugin-sdk'

export type LifecycleState =
  | 'available'
  | 'installed'
  | 'awaiting_approval'
  | 'activating'
  | 'active'
  | 'deactivating'
  | 'revoked'
  | 'error'
  | 'incompatible'

export type Outcome = {
  state: LifecycleState
  reason: ActivityReason
  /** The same operation applied again: nothing new was done. */
  replayed?: boolean
  /** Disposers that failed; the instance stays blocked until reconciliation clears them. */
  pending?: number
}

/** What the official backend code of a plugin gets while it is being switched on. */
export type ActivationHost = {
  readonly generation: number
  /** Aborts as soon as this generation is switched off. Pass it to every outbound call. */
  readonly signal: AbortSignal
  /** Throws unless this generation is still the live one. Call before every effect. */
  guard(): Promise<void>
  handler(name: string, fn: (input: unknown, guard: () => Promise<void>) => unknown): void
  timer(everyMs: number, fn: () => void | Promise<void>): void
  listener(subscribe: () => () => void): void
}

export type PluginModule = { activate(host: ActivationHost): void | Promise<void> }

export type LifecycleDeps = {
  store: Pick<typeof pluginStore, 'get' | 'create' | 'update' | 'remove' | 'forTeam'>
  resources: ResourceTable
  manifest: (pluginId: string) => PluginManifest | undefined
  module: (pluginId: string) => PluginModule | undefined
  activity: ActivitySink
  sealer?: NonNullable<Parameters<typeof secretsStatus>[2]>
  /** Called once an instance is active. Errors are ignored. */
  onActive?: (key: InstanceKey) => Promise<unknown>
  /** Clears what the instance left waiting. A failure keeps it blocked until a later stop clears it. */
  onStop?: (key: InstanceKey) => Promise<unknown>
}

/** `ownerUserId` names the person a Bot instance belongs to; a Bot instance without one is refused. */
export type Operation = {
  key: InstanceKey
  operationId: string
  actor: string
  ownerUserId?: string
}
export type Consent = { by: string }

export class Denied extends Error {
  constructor(readonly reason: 'inactive' | 'stale_generation' | 'no_handler') {
    super(reason)
    this.name = 'PluginCallDenied'
  }
}

export function stateOf(row: InstanceRow | undefined, fingerprint: string): LifecycleState {
  if (!row) return 'available'
  if (row.effective !== 'inactive') return row.effective
  if (row.desired === 'revoked') return 'revoked'
  const approved = row.consents.some((c) => c.fingerprint === fingerprint)

  return row.desired === 'active' && !approved ? 'awaiting_approval' : 'installed'
}
