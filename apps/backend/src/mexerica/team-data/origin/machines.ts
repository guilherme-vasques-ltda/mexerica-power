// A team's runtimes and Boxes (MEP-183). Each is gone only once the other side confirmed it: a
// runtime's paired binding before its row, a Box's machine and its OpenRouter key separately. The
// manifest keeps who owns each, so a retry after the row is gone still knows what to confirm.
import { deleteBox } from '@/lib/agent/devices/box-delete'
import { revokeOpenRouterKey } from '@/lib/agent/devices/box-openrouter'
import { agentDevices } from '@/lib/agent/devices/store'
import { revokePairedBinding } from '@/lib/claude-code-preview/runtime-pairing-client'
import { invalidateRuntimeSecretCache } from '@/lib/claude-code-preview/runtime-registry-credentials'

import { boxDepartures, departureId, keepBoxDeparture, killDepartedBox } from './box-departures'

import { collection, countSteps, runSteps, sameId } from './steps'

import type { Step } from './steps'
import type { Domain, Ref, Target } from './types'
import type { ClaudeCodeRuntimeDoc } from '@/lib/claude-code-preview/runtime-registry'

const runtimes = () => collection('claude_code_runtimes')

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
export const runtimesDomain = (revoke = revokePairedBinding): Domain => ({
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
        return doc ? revoke(doc as unknown as ClaudeCodeRuntimeDoc) : false
      },
    })),
  // Each binding was revoked and confirmed as an effect: the rows go in the job's transaction.
  erase: async (target, manifest, session) => {
    const refs = manifest.refs?.runtimes ?? []

    await runSteps(runtimeSteps(target, refs), session)
    for (const ref of refs) {
      await runtimes().deleteOne({ _id: ref.id as never, teamId: ref.teamId }, { session })
      invalidateRuntimeSecretCache(ref.teamId!, ref.id!)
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

/**
 * The team's Boxes, found by `box.teamId`, never by the user who carries the transport: a Box of
 * another team, or a person's own computer, is not touched.
 */
export const boxesDomain = (
  machine = deleteBox,
  key = revokeOpenRouterKey,
  departed = killDepartedBox,
): Domain => ({
  name: 'team-boxes',
  kind: 'team',
  collections: ['agent_devices', 'box_usage_samples'],
  discover: async (target) => {
    const boxes = await agentDevices()
      .find(
        { 'box.teamId': sameId(target.id) },
        { projection: { userId: 1, deviceId: 1, 'box.openRouterKeyHash': 1 } },
      )
      .toArray()
    const gone = await boxDepartures()
      .find({ teamId: sameId(target.id) })
      .toArray()
    const refs = new Map<string, Ref>()

    for (const { userId, deviceId, box } of [...boxes, ...gone])
      if (!refs.has(departureId(userId, deviceId)))
        refs.set(departureId(userId, deviceId), {
          userId,
          deviceId,
          ...(box?.openRouterKeyHash ? { keyHash: box.openRouterKeyHash } : {}),
        })

    return {
      counts: {
        agent_devices: boxes.length,
        mexerica_box_departures: gone.length,
        ...(await countSteps(usage(target))),
      },
      refs: { boxes: [...refs.values()] },
    }
  },
  effects: (target, manifest) =>
    (manifest.refs?.boxes ?? []).flatMap(({ userId, deviceId, keyHash }) => [
      {
        key: `box:${userId!}:${deviceId!}`,
        run: async () => {
          const box = await agentDevices().findOne({ userId: userId!, deviceId: deviceId! })

          if (box) {
            // Moved to another team: not this team's to kill.
            if (!sameId(target.id).test(box.box?.teamId ?? '')) return false
            // The references stay until the kill is confirmed, even once the row is gone.
            if (!(await keepBoxDeparture(box))) return false

            return machine(userId!, deviceId!)
          }
          const kept = await boxDepartures().findOne({
            _id: departureId(userId!, deviceId!),
            teamId: sameId(target.id),
          })

          return kept ? departed(kept) : false
        },
      },
      ...(keyHash ? [{ key: `openrouter:${keyHash}`, run: () => key(keyHash) }] : []),
    ]),
  // Every kill and key was confirmed as an effect: the kept references go with the samples.
  erase: async (target, _manifest, session) => {
    await runSteps(usage(target), session)
    await boxDepartures().deleteMany({ teamId: sameId(target.id) }, { session })
  },
  residue: async (target) => ({
    agent_devices: await agentDevices().countDocuments({ 'box.teamId': sameId(target.id) }),
    mexerica_box_departures: await boxDepartures().countDocuments({ teamId: sameId(target.id) }),
    ...(await countSteps(usage(target))),
  }),
})

export const teamBoxes = boxesDomain()
