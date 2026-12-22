import { pluginActivity } from './activity'
import { createApprovals } from './approvals'
import { secretsStatus } from './context'
import { ownedInstanceId } from './context-model'
import { createJobs } from './jobs-engine'
import { createLifecycleCore } from './lifecycle-core'
import { Denied, stateOf } from './lifecycle-model'
import { reconcileTeam } from './lifecycle-reconcile'
import { declarationFingerprint, permissionKey } from './policy'
import { ResourceTable, resourceKey } from './resources'
import { PluginStoreConflict, pluginStore } from './store'

import type { Consent, LifecycleDeps, LifecycleState, Operation, Outcome } from './lifecycle-model'
import type { Handler } from './resources'
import type { InstanceKey, InstanceRow } from './store'

export * from './lifecycle-model'

const MAX_CONSENTS = 16

/** Runs `work`, but stops waiting for it the moment its generation is switched off. */
async function untilAborted<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  if (signal.aborted) throw new Denied('stale_generation')
  let stop = () => {}
  const aborted = new Promise<never>((_resolve, reject) => {
    stop = () => {
      reject(new Denied('stale_generation'))
    }
    signal.addEventListener('abort', stop, { once: true })
  })

  try {
    return await Promise.race([work(), aborted])
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

/** One table per process: every default lifecycle sees, and can stop, what another one started. */
const processResources = new ResourceTable()

export function createLifecycle(deps: LifecycleDeps) {
  const { store, resources } = deps
  const core = createLifecycleCore(deps)
  const { serial, audit, finish, load, current, stop, launch, requiredManifest, launching } = core

  async function install(op: Operation): Promise<Outcome> {
    return serial(resourceKey(op.key), async () => {
      const manifest = requiredManifest(op.key.pluginId)

      if (!manifest)
        return finish(op, 'install', { state: 'incompatible', reason: 'incompatible' }, 0)
      const fingerprint = declarationFingerprint(manifest)
      const ownerUserId = op.key.subjectKind === 'user' ? op.key.subjectId : op.ownerUserId

      if (op.key.subjectKind === 'bot' && !ownerUserId)
        return finish(op, 'install', { state: 'available', reason: 'invalid_input' }, 0)
      const existing = await load(op.key)

      if (existing)
        return { state: stateOf(existing, fingerprint), reason: 'ok', replayed: true } as Outcome
      await audit(op, 'install', 'started', 'ok', 0)
      await store
        .create({
          ...op.key,
          ...(ownerUserId ? { ownerUserId } : {}),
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
      const ns = {
        teamId: op.key.teamId,
        pluginId: op.key.pluginId,
        instanceId: ownedInstanceId(op.key.instanceId, row.ownerUserId),
      }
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
    const output = await untilAborted(found.signal, async () => (found.fn as Handler)(input))
    const after = await load(key)

    if (after?.effective !== 'active' || after.generation !== found.generation)
      throw new Denied('stale_generation')

    return output
  }

  return {
    install,
    activate,
    deactivate: (op: Operation) => switchOff(op, 'deactivate'),
    revoke: (op: Operation) => switchOff(op, 'revoke'),
    uninstall,
    invoke,
    reconcile: (teamId: string) => reconcileTeam(core, deps, teamId),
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
    resources: processResources,
    manifest,
    module,
    activity: pluginActivity,
    onStop: async (key) => {
      const stopped = await Promise.allSettled([
        createApprovals().invalidateInstance(key),
        createJobs({
          manifest,
          instance: async () => undefined,
          run: async () => {},
        }).cancelInstance(key),
      ])
      const failed = stopped.find((r) => r.status === 'rejected')

      if (failed) throw failed.reason
    },
  })
