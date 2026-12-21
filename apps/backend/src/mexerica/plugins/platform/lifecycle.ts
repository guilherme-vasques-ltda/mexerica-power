import { API_VERSION } from '@mexerica/plugin-sdk'

import { pluginActivity } from './activity'
import { secretsStatus } from './context'
import { declarationFingerprint, permissionKey } from './policy'
import { ResourceTable, StaleGeneration, resourceKey } from './resources'
import { PluginStoreConflict, pluginStore } from './store'

import type { ActivityOperation, ActivityReason, ActivitySink } from './activity'
import type { Handler, ResourceDraft } from './resources'
import type { InstanceKey, InstanceRow } from './store'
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
  sealer?: Parameters<typeof secretsStatus>[2]
  /** Called once an instance is active, and as soon as a switch-off has blocked it. Errors are ignored. */
  onActive?: (key: InstanceKey) => Promise<unknown>
  onStop?: (key: InstanceKey) => Promise<unknown>
}

export type Operation = { key: InstanceKey; operationId: string; actor: string }
export type Consent = { by: string }

export class Denied extends Error {
  constructor(readonly reason: 'inactive' | 'stale_generation' | 'no_handler') {
    super(reason)
    this.name = 'PluginCallDenied'
  }
}

const MAX_CONSENTS = 16

export function stateOf(row: InstanceRow | undefined, fingerprint: string): LifecycleState {
  if (!row) return 'available'
  if (row.effective !== 'inactive') return row.effective
  if (row.desired === 'revoked') return 'revoked'
  const approved = row.consents.some((c) => c.fingerprint === fingerprint)

  return row.desired === 'active' && !approved ? 'awaiting_approval' : 'installed'
}

export function createLifecycle(deps: LifecycleDeps) {
  const { store, resources } = deps
  const chains = new Map<string, Promise<unknown>>()
  const launching = new Map<string, Promise<Outcome>>()

  function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const run = (chains.get(key) ?? Promise.resolve()).catch(() => {}).then(fn)

    chains.set(key, run)
    void run.finally(() => chains.get(key) === run && chains.delete(key)).catch(() => {})

    return run
  }

  const audit = (
    op: Operation,
    operation: ActivityOperation,
    outcome: 'started' | 'ok' | 'denied' | 'failed',
    reason: ActivityReason,
    revision: number,
  ) =>
    deps.activity.record({
      teamId: op.key.teamId,
      pluginId: op.key.pluginId,
      instanceId: op.key.instanceId,
      actor: op.actor,
      operation,
      outcome,
      reason,
      revision,
    })
  const finish = async (
    op: Operation,
    operation: ActivityOperation,
    result: Outcome,
    revision: number,
  ) => {
    const outcome = result.reason === 'ok' ? 'ok' : result.reason === 'error' ? 'failed' : 'denied'

    await audit(op, operation, outcome, result.reason, revision).catch(() => {})

    return result
  }

  const load = async (key: InstanceKey) => {
    const found = await store.get(key)

    return found.found ? found.row : undefined
  }

  async function current(key: InstanceKey, fingerprint: string, reason: ActivityReason) {
    return { state: stateOf(await load(key), fingerprint), reason } satisfies Outcome
  }

  function hostFor(draft: ResourceDraft, key: InstanceKey): ActivationHost {
    const guard = async () => {
      const row = await load(key)

      if (
        !row ||
        (row.effective !== 'activating' && row.effective !== 'active') ||
        row.generation !== draft.generation ||
        resources.isStale(draft.key, draft.generation)
      )
        throw new StaleGeneration()
    }

    return {
      generation: draft.generation,
      guard,
      handler: (name, fn) => draft.handler(name, (input) => fn(input, guard)),
      timer: (everyMs, fn) =>
        draft.timer(everyMs, () => {
          void guard()
            .then(fn)
            .catch(() => {})
        }),
      listener: (subscribe) => draft.listener(subscribe),
    }
  }

  /** The row is already claimed as `activating` at its generation. Prepare, publish, then confirm. */
  async function launch(
    op: Operation,
    claimed: InstanceRow,
    fingerprint: string,
  ): Promise<Outcome> {
    const mod = deps.module(op.key.pluginId)
    const id = resourceKey(op.key)
    const fail = async (reason: ActivityReason, state: 'error' | 'incompatible') => {
      await store.update(op.key, claimed.revision, { effective: state }).catch(() => {})

      return { state, reason } satisfies Outcome
    }

    if (!mod) return fail('incompatible', 'incompatible')
    let draft: ResourceDraft

    try {
      draft = resources.prepare(id, claimed.generation)
    } catch {
      return current(op.key, fingerprint, 'stale_generation')
    }
    try {
      await mod.activate(hostFor(draft, op.key))
    } catch {
      await draft.discard()

      return fail('error', 'error')
    }
    const published = resources.publish(draft)

    if (published !== 'published') {
      await draft.discard()

      return current(op.key, fingerprint, published === 'exists' ? 'ok' : 'stale_generation')
    }
    try {
      await store.update(op.key, claimed.revision, { effective: 'active' })
    } catch (error) {
      await resources.release(id, claimed.generation)
      if (error instanceof PluginStoreConflict)
        return current(op.key, fingerprint, 'stale_generation')

      throw error
    }

    await deps.onActive?.(op.key).catch(() => {})

    return { state: 'active', reason: 'ok' }
  }

  /** First write blocks new calls and raises the generation; then the old resources are cleared. */
  async function stop(
    op: Operation,
    row: InstanceRow,
    patch: Partial<Pick<InstanceRow, 'desired' | 'approved' | 'consents'>>,
    fingerprint: string,
  ): Promise<Outcome> {
    const id = resourceKey(op.key)
    let base = row
    let blocked: InstanceRow | undefined

    for (let attempt = 0; attempt < 3 && !blocked; attempt++) {
      try {
        blocked = await store.update(op.key, base.revision, {
          ...patch,
          effective: 'deactivating',
          generation: base.generation + 1,
          lastOperation: op.operationId,
        })
      } catch (error) {
        if (!(error instanceof PluginStoreConflict)) throw error
        const fresh = await load(op.key)

        if (!fresh) return { state: 'available', reason: 'ok' }
        base = fresh
      }
    }
    if (!blocked) return current(op.key, fingerprint, 'conflict')
    await deps.onStop?.(op.key).catch(() => {})
    const left = await resources.release(id, base.generation)

    if (left) return { state: 'deactivating', reason: 'cleanup_pending', pending: left }
    const done = await store.update(op.key, blocked.revision, { effective: 'inactive' })

    return { state: stateOf(done, fingerprint), reason: 'ok' }
  }

  const requiredManifest = (pluginId: string) => {
    const manifest = deps.manifest(pluginId)

    return manifest && manifest.apiVersion === API_VERSION ? manifest : undefined
  }

  async function install(op: Operation): Promise<Outcome> {
    return serial(resourceKey(op.key), async () => {
      const manifest = requiredManifest(op.key.pluginId)

      if (!manifest)
        return finish(op, 'install', { state: 'incompatible', reason: 'incompatible' }, 0)
      const fingerprint = declarationFingerprint(manifest)
      const existing = await load(op.key)

      if (existing)
        return { state: stateOf(existing, fingerprint), reason: 'ok', replayed: true } as Outcome
      await audit(op, 'install', 'started', 'ok', 0)
      await store
        .create({
          ...op.key,
          ...(op.key.subjectKind === 'user' ? { ownerUserId: op.key.subjectId } : {}),
          declaration: { version: manifest.version, fingerprint },
        })
        .catch(async (error) => {
          if (error instanceof PluginStoreConflict) return undefined
          throw error
        })

      return finish(op, 'install', { state: 'installed', reason: 'ok' }, 1)
    })
  }

  type Claim = Outcome | { launching: Promise<Outcome>; joined: boolean }

  /** The claim runs under the instance's lock; the launch does not, so a switch-off can overtake it. */
  async function activate(op: Operation, consent?: Consent): Promise<Outcome> {
    const claim: Claim = await serial(resourceKey(op.key), async (): Promise<Claim> => {
      const running = launching.get(resourceKey(op.key))

      if (running) return { launching: running, joined: true }
      const manifest = requiredManifest(op.key.pluginId)

      if (!manifest || !deps.module(op.key.pluginId))
        return finish(op, 'activate', { state: 'incompatible', reason: 'incompatible' }, 0)
      const fingerprint = declarationFingerprint(manifest)
      let row = await load(op.key)

      if (!row) return finish(op, 'activate', { state: 'available', reason: 'invalid_input' }, 0)
      if (
        row.effective === 'active' &&
        row.desired === 'active' &&
        row.declaration.fingerprint === fingerprint
      )
        return { state: 'active', reason: 'ok', replayed: true }
      if (row.effective === 'activating' || row.effective === 'deactivating')
        return { state: row.effective, reason: 'conflict' }

      if (row.declaration.fingerprint !== fingerprint) {
        const reset = { approved: [], consents: [] }
        const declaration = { version: manifest.version, fingerprint }

        if (row.effective === 'active' || row.effective === 'error') {
          const stopped = await stop(op, row, { ...reset }, fingerprint)

          if (stopped.state === 'deactivating') return finish(op, 'activate', stopped, row.revision)
          row = await load(op.key)
          if (!row) return stopped
        }
        row = await store.update(op.key, row.revision, {
          ...reset,
          declaration,
          effective: 'inactive',
        })
      }
      if (row.desired === 'revoked' && !consent)
        return finish(
          op,
          'activate',
          { state: 'revoked', reason: 'awaiting_approval' },
          row.revision,
        )
      const patch = consent
        ? {
            approved: manifest.permissions.map(permissionKey),
            consents: [
              ...row.consents.slice(-(MAX_CONSENTS - 1)),
              { by: consent.by, at: new Date(), fingerprint },
            ],
          }
        : {}

      if (!consent && !row.consents.some((c) => c.fingerprint === fingerprint)) {
        if (row.desired !== 'active')
          await store.update(op.key, row.revision, { desired: 'active' })

        return finish(
          op,
          'activate',
          { state: 'awaiting_approval', reason: 'awaiting_approval' },
          row.revision,
        )
      }
      const ns = { teamId: op.key.teamId, pluginId: op.key.pluginId, instanceId: op.key.instanceId }
      const secrets = await secretsStatus(ns, manifest, deps.sealer)

      if (secrets !== 'ok') {
        await store.update(op.key, row.revision, { effective: 'error' })

        return finish(op, 'activate', { state: 'error', reason: secrets }, row.revision)
      }
      await audit(op, 'activate', 'started', 'ok', row.revision)
      let claimed: InstanceRow

      try {
        claimed = await store.update(op.key, row.revision, {
          ...patch,
          desired: 'active',
          effective: 'activating',
          lastOperation: op.operationId,
        })
      } catch (error) {
        if (error instanceof PluginStoreConflict)
          return finish(
            op,
            'activate',
            await current(op.key, fingerprint, 'conflict'),
            row.revision,
          )
        throw error
      }

      const flight = launch(op, claimed, fingerprint).then((result) =>
        finish(op, 'activate', result, claimed.revision),
      )
      const id = resourceKey(op.key)

      launching.set(id, flight)
      void flight
        .finally(() => launching.get(id) === flight && launching.delete(id))
        .catch(() => {})

      return { launching: flight, joined: false }
    })

    if (!('launching' in claim)) return claim
    const result = await claim.launching

    return claim.joined ? { ...result, replayed: true } : result
  }

  async function switchOff(op: Operation, kind: 'deactivate' | 'revoke'): Promise<Outcome> {
    return serial(resourceKey(op.key), async () => {
      const manifest = deps.manifest(op.key.pluginId)
      const row = await load(op.key)
      const fingerprint = manifest ? declarationFingerprint(manifest) : ''

      if (!row) return { state: 'available', reason: 'ok', replayed: true }
      const target = kind === 'revoke' ? 'revoked' : 'inactive'

      if (row.effective === 'inactive' && row.desired === target)
        return { state: stateOf(row, fingerprint), reason: 'ok', replayed: true }
      await audit(op, kind, 'started', 'ok', row.revision)
      const result = await stop(
        op,
        row,
        kind === 'revoke'
          ? { desired: 'revoked', approved: [], consents: [] }
          : { desired: 'inactive' },
        fingerprint,
      )

      return finish(op, kind, result, row.revision + 1)
    })
  }

  async function uninstall(op: Operation): Promise<Outcome> {
    const stopped = await switchOff(op, 'deactivate')

    if (stopped.state === 'deactivating') return stopped

    return serial(resourceKey(op.key), async () => {
      const row = await load(op.key)

      if (row) await store.remove(op.key, row.revision)

      return finish(op, 'uninstall', { state: 'available', reason: 'ok' }, row?.revision ?? 0)
    })
  }

  async function invoke(key: InstanceKey, name: string, input?: unknown) {
    const row = await load(key)

    if (!row || row.desired !== 'active' || row.effective !== 'active') throw new Denied('inactive')
    const found = resources.handler(resourceKey(key), name)

    if (!found) throw new Denied('no_handler')
    if (found.generation !== row.generation) throw new Denied('stale_generation')

    return (found.fn as Handler)(input)
  }

  async function reconcile(teamId: string): Promise<{ key: InstanceKey; state: LifecycleState }[]> {
    const results: { key: InstanceKey; state: LifecycleState }[] = []

    for (const listed of await store.forTeam(teamId)) {
      const key: InstanceKey = {
        teamId: listed.teamId,
        pluginId: listed.pluginId,
        instanceId: listed.instanceId,
        subjectKind: listed.subjectKind,
        subjectId: listed.subjectId,
      }
      const op: Operation = { key, operationId: 'reconcile', actor: 'system' }

      const state = await serial(resourceKey(key), async () => {
        const row = await load(key)

        if (!row) return 'available' as const
        const manifest = requiredManifest(key.pluginId)
        const fingerprint = manifest ? declarationFingerprint(manifest) : ''
        const id = resourceKey(key)
        const down = async (patch: Parameters<typeof stop>[2]) =>
          (await stop(op, row, patch, fingerprint)).state

        if (!manifest || !deps.module(key.pluginId)) {
          if (row.effective === 'incompatible') return 'incompatible' as const
          await stop(op, row, {}, fingerprint)
          const after = await load(key)

          if (after && after.effective === 'inactive')
            await store.update(key, after.revision, { effective: 'incompatible' })

          return 'incompatible' as const
        }
        if (row.effective === 'deactivating' || row.effective === 'activating') return down({})
        if (row.effective !== 'active') return stateOf(row, fingerprint)
        if (row.desired !== 'active') return down({})
        if (row.declaration.fingerprint !== fingerprint) return down({ approved: [], consents: [] })
        if (resources.count(id) > 0) return 'active' as const
        const claimed = await store.update(key, row.revision, {
          effective: 'activating',
          generation: row.generation + 1,
          lastOperation: op.operationId,
        })

        return (await launch(op, claimed, fingerprint)).state
      })

      results.push({ key, state })
    }

    return results
  }

  return {
    install,
    activate,
    deactivate: (op: Operation) => switchOff(op, 'deactivate'),
    revoke: (op: Operation) => switchOff(op, 'revoke'),
    uninstall,
    invoke,
    reconcile,
    state: async (key: InstanceKey): Promise<LifecycleState> => {
      const manifest = deps.manifest(key.pluginId)

      return stateOf(await load(key), manifest ? declarationFingerprint(manifest) : '')
    },
  }
}

export const defaultLifecycle = (
  manifest: LifecycleDeps['manifest'],
  module: LifecycleDeps['module'],
) =>
  createLifecycle({
    store: pluginStore,
    resources: new ResourceTable(),
    manifest,
    module,
    activity: pluginActivity,
  })
