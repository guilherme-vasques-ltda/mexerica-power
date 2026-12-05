// A team's runtimes and Boxes (MEP-183). Each is gone only once the other side confirmed it: a
// runtime's paired binding before its row, a Box's machine and its OpenRouter key separately. The
// manifest keeps who owns each, so a retry after the row is gone still knows what to confirm.
import { deleteBox } from '@/lib/agent/devices/box-delete'
import { revokeOpenRouterKey } from '@/lib/agent/devices/box-openrouter'
import { agentDevices } from '@/lib/agent/devices/store'
import { revokePairedBinding } from '@/lib/claude-code-preview/runtime-pairing-client'
import { discardRuntimeDeletion } from '@/lib/claude-code-preview/runtime-portability-store'
import { removeTeamRuntime } from '@/lib/claude-code-preview/runtime-registry'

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
  erase: async (target, manifest) => {
    const refs = manifest.refs?.runtimes ?? []

    for (const ref of refs) await discardRuntimeDeletion(ref.teamId!, ref.id!)
    await runSteps(runtimeSteps(target, refs))
    for (const ref of refs) await removeTeamRuntime(ref.teamId!, ref.id!)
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
export const boxesDomain = (machine = deleteBox, key = revokeOpenRouterKey): Domain => ({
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

    return {
      counts: { agent_devices: boxes.length, ...(await countSteps(usage(target))) },
      refs: {
        boxes: boxes.map(({ userId, deviceId, box }) => ({
          userId,
          deviceId,
          ...(box?.openRouterKeyHash ? { keyHash: box.openRouterKeyHash } : {}),
        })),
      },
    }
  },
  effects: (target, manifest) =>
    (manifest.refs?.boxes ?? []).flatMap(({ userId, deviceId, keyHash }) => [
      {
        key: `box:${userId!}:${deviceId!}`,
        run: async () => {
          const box = await agentDevices().findOne({ userId: userId!, deviceId: deviceId! })

          // Gone without a confirmed kill, or moved to another team: nothing here proves it.
          if (!box || !sameId(target.id).test(box.box?.teamId ?? '')) return false

          return machine(userId!, deviceId!)
        },
      },
      ...(keyHash ? [{ key: `openrouter:${keyHash}`, run: () => key(keyHash) }] : []),
    ]),
  erase: (target) => runSteps(usage(target)),
  residue: async (target) => ({
    agent_devices: await agentDevices().countDocuments({ 'box.teamId': sameId(target.id) }),
    ...(await countSteps(usage(target))),
  }),
})

export const teamBoxes = boxesDomain()
