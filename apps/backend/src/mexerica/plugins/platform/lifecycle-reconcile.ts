import { resourceKey } from './resources'
import { declarationFingerprint } from './policy'
import { stateOf } from './lifecycle-model'

import type { LifecycleCore } from './lifecycle-core'
import type { LifecycleDeps, LifecycleState, Operation } from './lifecycle-model'
import type { InstanceKey } from './store'

export async function reconcileTeam(
  core: LifecycleCore,
  deps: LifecycleDeps,
  teamId: string,
): Promise<{ key: InstanceKey; state: LifecycleState }[]> {
  const { serial, load, requiredManifest, stop, launch } = core
  const { store, resources } = deps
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
