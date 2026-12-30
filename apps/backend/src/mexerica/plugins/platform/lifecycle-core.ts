import { API_VERSION } from '@mexerica/plugin-sdk'

import { StaleGeneration, resourceKey } from './resources'
import { Denied, stateOf } from './lifecycle-model'
import { declarationFingerprint } from './policy'
import { PluginStoreConflict } from './store'

import type { ActivityOperation, ActivityReason } from './activity'
import type { ResourceDraft } from './resources'
import type { ActivationHost, LifecycleDeps, Operation, Outcome } from './lifecycle-model'
import type { InstanceKey, InstanceRow } from './store'

/** Runs `work`, but stops waiting for it the moment its generation is switched off. */
export async function untilAborted<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  if (signal.aborted) throw new Denied('stale_generation')
  let stop = () => {}
  const aborted = new Promise<never>((_resolve, reject) => {
    stop = () => {
      reject(new Denied('stale_generation', true))
    }
    signal.addEventListener('abort', stop, { once: true })
  })

  try {
    return await Promise.race([work(), aborted])
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

export function createLifecycleCore(deps: LifecycleDeps) {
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

  const requiredManifest = (pluginId: string) => {
    const manifest = deps.manifest(pluginId)

    return manifest && manifest.apiVersion === API_VERSION ? manifest : undefined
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
      signal: draft.signal,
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

    // What an earlier generation left here, when another process switched it off.
    await resources.release(id, claimed.generation - 1)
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

  /** Builds this process's resources for an instance another process, or an earlier run, switched on. */
  async function adopt(key: InstanceKey): Promise<void> {
    const row = await load(key)
    const mod = deps.module(key.pluginId)
    const manifest = requiredManifest(key.pluginId)
    const id = resourceKey(key)

    if (row?.effective !== 'active' || !mod || !manifest) return
    if (row.declaration.fingerprint !== declarationFingerprint(manifest)) return
    if (resources.generation(id) === row.generation || resources.isStale(id, row.generation)) return
    if (await resources.release(id, row.generation - 1)) return
    const draft = resources.prepare(id, row.generation)

    try {
      await mod.activate(hostFor(draft, key))
    } catch {
      await draft.discard()

      return
    }
    if (resources.publish(draft) !== 'published') await draft.discard()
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
    const held = await resources.release(id, base.generation)
    const cleared = await (deps.onStop?.(op.key) ?? Promise.resolve()).then(
      () => true,
      () => false,
    )
    const left = held + (cleared ? 0 : 1)

    if (left) return { state: 'deactivating', reason: 'cleanup_pending', pending: left }
    const done = await store.update(op.key, blocked.revision, { effective: 'inactive' })

    return { state: stateOf(done, fingerprint), reason: 'ok' }
  }

  return { serial, audit, finish, load, current, stop, launch, adopt, requiredManifest, launching }
}

export type LifecycleCore = ReturnType<typeof createLifecycleCore>
