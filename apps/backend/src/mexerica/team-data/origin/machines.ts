// A team's runtimes and Boxes (MEP-183). Each is gone only once the other side confirmed it: a
// runtime's paired binding before its row, a Box's machine and its OpenRouter key separately. The
// manifest keeps who owns each, so a retry after the row is gone still knows what to confirm.
import { revokeOpenRouterKey } from '@/lib/agent/devices/box-openrouter'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { holderChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { agentDevices } from '@/lib/agent/devices/store'
import { protectBox } from '@/mexerica/vault-readers'

import { boxDepartures, departureId, killDepartedBox, orphanKeys } from './box-departures'

import { collection, countSteps, runSteps, sameId } from './steps'

import type { Step } from './steps'
import type { Domain, Manifest, Ref, Target } from './types'

const runtimes = () => collection('claude_code_runtimes')

/** A row the removed runtime registry left behind (#6585): what a revocation would need. */
type LeftoverRuntimeDoc = { url: string }

/**
 * The registry and its pairing are gone from the server, and `remove-registered-runtimes`
 * revoked every binding before the update, so a row left behind holds nothing to revoke.
 */
const nothingToRevoke = async (_doc: LeftoverRuntimeDoc) => true

const runtimeSteps = (target: Target, refs: Ref[]): Step[] => {
  const ids = refs.map((ref) => ref.id!)

  return [
    { collection: 'team_runtime_fallbacks', filter: { teamId: target.oid } },
    { collection: 'agent_runtime_deletions', filter: { teamId: sameId(target.id) } },
    {
      collection: 'agent_runtime_metric_samples',
      filter: { $or: [{ teamId: sameId(target.id) }, { runtimeId: { $in: ids } }] },
    },
    { collection: 'agent_runtime_quota_samples', filter: { runtimeId: { $in: ids } } },
  ]
}

/** The team's runtimes: the paired binding revoked and confirmed, then their samples, then them. */
export const runtimesDomain = (
  revoke: (doc: LeftoverRuntimeDoc) => Promise<boolean> = nothingToRevoke,
): Domain => ({
  name: 'team-runtimes',
  kind: 'team',
  collections: [
    'claude_code_runtimes',
    'team_runtime_fallbacks',
    'agent_runtime_deletions',
    'agent_runtime_metric_samples',
    'agent_runtime_quota_samples',
  ],
  discover: async (target) => {
    const refs = (
      await runtimes()
        .find({ teamId: sameId(target.id) }, { projection: { _id: 1, teamId: 1 } })
        .toArray()
    ).map((row) => ({ id: String(row._id), teamId: String(row.teamId) }))

    return {
      counts: {
        claude_code_runtimes: refs.length,
        ...(await countSteps(runtimeSteps(target, refs))),
      },
      refs: { runtimes: refs },
    }
  },
  effects: (_target, manifest) =>
    (manifest.refs?.runtimes ?? []).map((ref) => ({
      key: `runtime:${ref.id!}`,
      run: async () => {
        const doc = await runtimes().findOne({ _id: ref.id as never, teamId: ref.teamId })

        // Without the row there is no key left to ask the runtime with: nothing proves it.
        return doc ? revoke(doc as unknown as LeftoverRuntimeDoc) : false
      },
    })),
  // Each binding was revoked and confirmed as an effect: the rows go in the job's transaction.
  erase: async (target, manifest, session) => {
    const refs = manifest.refs?.runtimes ?? []

    await runSteps(runtimeSteps(target, refs), session)
    for (const ref of refs) {
      await runtimes().deleteOne({ _id: ref.id as never, teamId: ref.teamId }, { session })
    }
  },
  residue: async (target, manifest) => {
    const refs = manifest.refs?.runtimes ?? []

    return {
      claude_code_runtimes: await runtimes().countDocuments({ teamId: sameId(target.id) }),
      ...(await countSteps(runtimeSteps(target, refs))),
    }
  },
})

export const teamRuntimes = runtimesDomain()

const usage = (target: Target): Step[] => [
  { collection: 'box_usage_samples', filter: { teamId: sameId(target.id) } },
]

/** A Box of this team. A pod of a managed runtime (`k8s`) is not a Box the Box provider kills. */
const teamBox = (target: Target) => ({
  'box.teamId': sameId(target.id),
  'box.provider': { $ne: 'k8s' as const },
})

/** A Box with the key it carries: a key made after the manifest is another reference. */
const refKey = (userId: string, deviceId: string, keyHash?: string) =>
  `${departureId(userId, deviceId)}#${keyHash ?? ''}`

const boxRefs = (manifest: Manifest) => manifest.refs?.boxes ?? []
const orphanRefs = (manifest: Manifest) => (manifest.refs?.keys ?? []).map((ref) => ref.keyHash!)

/** The Box's runtime tunnel closes, as deleting a Box closes it; true once the message went out. */
const closeHolder = (userId: string, deviceId: string) =>
  tunnelBus()
    .publish(holderChannel(userId, deviceId), JSON.stringify({ t: 'revoke' }))
    .then(
      () => true,
      () => false,
    )

/**
 * The team's Boxes, found by `box.teamId`, never by the user who carries the transport: a Box of
 * another team, or a person's own computer, is not touched. A kill counts only as the provider
 * confirms it from the kept references: deleteBox reports a kill that failed on the deployment's
 * own account as done, and reads the key before the kill, so it is not used here.
 */
export const boxesDomain = (
  close: (userId: string, deviceId: string) => Promise<boolean> = closeHolder,
  key = revokeOpenRouterKey,
  departed = killDepartedBox,
): Domain => ({
  name: 'team-boxes',
  kind: 'team',
  collections: ['agent_devices', 'box_usage_samples'],
  discover: async (target) => {
    const boxes = await agentDevices()
      .find(teamBox(target), {
        projection: { userId: 1, deviceId: 1, 'box.openRouterKeyHash': 1 },
      })
      .toArray()
    const gone = await boxDepartures()
      .find({ teamId: sameId(target.id) })
      .toArray()
    const orphans = await orphanKeys()
      .find({ teamId: sameId(target.id) }, { projection: { _id: 1 } })
      .toArray()
    const refs = new Map<string, Ref>()

    for (const { userId, deviceId, box } of [...boxes, ...gone])
      if (!refs.has(refKey(userId, deviceId, box?.openRouterKeyHash)))
        refs.set(refKey(userId, deviceId, box?.openRouterKeyHash), {
          userId,
          deviceId,
          ...(box?.openRouterKeyHash ? { keyHash: box.openRouterKeyHash } : {}),
        })

    return {
      counts: {
        agent_devices: boxes.length,
        mexerica_box_departures: gone.length,
        mexerica_box_orphan_keys: orphans.length,
        ...(await countSteps(usage(target))),
      },
      refs: { boxes: [...refs.values()], keys: orphans.map((key) => ({ keyHash: key._id })) },
    }
  },
  // With the lease and the parent's fence: the rows leave, each with the Box it carried kept in the
  // same write. A key given afterwards finds no row and its giver revokes it, or keeps it owed.
  block: async (target, manifest, session) => {
    for (const { userId, deviceId } of boxRefs(manifest)) {
      const current = await agentDevices().findOne(
        { userId: userId!, deviceId: deviceId!, ...teamBox(target) },
        { session },
      )

      if (!current?.box) continue
      await protectBox(
        userId!,
        deviceId!,
        session,
        current.box.credentialScope === 'engine-restricted',
      )
      const left = await agentDevices().findOneAndDelete(
        { userId: userId!, deviceId: deviceId!, ...teamBox(target) },
        { session },
      )

      if (left?.box)
        await boxDepartures().updateOne(
          { _id: departureId(userId!, deviceId!) },
          {
            $set: { box: left.box, teamId: left.box.teamId },
            $setOnInsert: { userId: userId!, deviceId: deviceId!, recordedAt: target.now },
          },
          { upsert: true, session },
        )
    }
  },
  // From the departure alone, each time until all is confirmed: the tunnel closes, the provider
  // kills the machine, and the key the Box left with is revoked.
  effects: (target, manifest) => [
    ...new Map(
      boxRefs(manifest).map(({ userId, deviceId }) => [
        departureId(userId!, deviceId!),
        {
          key: `box:${userId!}:${deviceId!}`,
          run: async () => {
            const kept = await boxDepartures().findOne({
              _id: departureId(userId!, deviceId!),
              teamId: sameId(target.id),
            })

            if (!kept || !(await close(userId!, deviceId!)) || !(await departed(kept))) return false
            const keyHash = kept.box.openRouterKeyHash

            return !keyHash || key(keyHash)
          },
        },
      ]),
    ).values(),
    ...[
      ...new Set([
        ...boxRefs(manifest).flatMap((ref) => (ref.keyHash ? [ref.keyHash] : [])),
        ...orphanRefs(manifest),
      ]),
    ].map((keyHash) => ({ key: `openrouter:${keyHash}`, run: () => key(keyHash) })),
  ],
  // A reference goes only as the manifest names it, key included: its kill and key are confirmed.
  // Any other, or a key the Box got since, is new.
  erase: async (target, manifest, session) => {
    await runSteps(usage(target), session)
    const named = boxRefs(manifest).map(({ userId, deviceId, keyHash }) => ({
      _id: departureId(userId!, deviceId!),
      'box.openRouterKeyHash': keyHash ?? null,
    }))

    if (named.length)
      await boxDepartures().deleteMany({ $or: named, teamId: sameId(target.id) }, { session })
    await orphanKeys().deleteMany(
      { _id: { $in: orphanRefs(manifest) }, teamId: sameId(target.id) },
      { session },
    )
  },
  stale: async (target, manifest) => {
    const known = new Set(
      boxRefs(manifest).map((ref) => refKey(ref.userId!, ref.deviceId!, ref.keyHash)),
    )
    const rows = await agentDevices()
      .find(teamBox(target), { projection: { userId: 1, deviceId: 1, 'box.openRouterKeyHash': 1 } })
      .toArray()
    const kept = await boxDepartures()
      .find({ teamId: sameId(target.id) })
      .toArray()

    const owed = new Set(orphanRefs(manifest))
    const orphans = await orphanKeys()
      .find({ teamId: sameId(target.id) }, { projection: { _id: 1 } })
      .toArray()

    return (
      [...rows, ...kept]
        .map((row) => refKey(row.userId, row.deviceId, row.box?.openRouterKeyHash))
        .some((id) => !known.has(id)) || orphans.some((orphan) => !owed.has(orphan._id))
    )
  },
  residue: async (target) => ({
    agent_devices: await agentDevices().countDocuments(teamBox(target)),
    mexerica_box_departures: await boxDepartures().countDocuments({ teamId: sameId(target.id) }),
    mexerica_box_orphan_keys: await orphanKeys().countDocuments({ teamId: sameId(target.id) }),
    ...(await countSteps(usage(target))),
  }),
})

export const teamBoxes = boxesDomain()
