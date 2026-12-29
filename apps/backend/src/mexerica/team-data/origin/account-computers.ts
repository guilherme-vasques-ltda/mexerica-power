// The computers of a deleted account. In a team that goes on, the person leaves as any member does:
// their grants end and the team's cloud computers pass to its owner. Their own computers are cut
// off, then forgotten with their records. A cloud computer that passed to someone else may still
// carry the person's id as its address, and nothing of it is touched.
import { endSignInsOf } from '@/lib/agent/devices/agent-sign-ins'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { holderChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { revokeAgentDeviceCredential } from '@/lib/agent/devices/store'
import { revokeDepartedMember } from '@/lib/byos/departing-member'

import { teamPrefix } from '../sign-in-erasure'

import { collection, countSteps, idsOf, runSteps, sameId } from './steps'

import type { Step } from './steps'
import type { Domain, Target } from './types'
import type { HolderMessage } from '@/lib/agent/devices/local-runtime/protocol'
import type { Document } from 'mongodb'

const devices = 'agent_devices'

const own = ({ id }: Target) => ({ userId: sameId(id), box: { $exists: false } })

/** Teams that go on with someone else in charge; the person's own wait for their own erasure. */
const livingTeams = async ({ oid }: Target) =>
  (
    await idsOf('teams', {
      ownerID: { $ne: oid },
      members: { $elemMatch: { userId: oid, deletedAt: { $exists: false } } },
      deletedAt: { $exists: false },
    })
  ).map(String)

/** What still lets the person into someone else's computer, or someone else into one through them. */
const reach = ({ id }: Target) => ({
  $or: [
    { 'access.userIds': id },
    { 'access.managerIds': id },
    { signIns: { $elemMatch: { userId: id, endedAt: { $exists: false } } } },
    { box: { $exists: true }, 'box.createdBy': id, 'box.provider': { $ne: 'k8s' } },
  ],
  userId: { $not: sameId(id) },
})

const deviceIds = (filter: Document) => idsOf(devices, filter, 'deviceId') as Promise<string[]>

async function steps(target: Target): Promise<Step[]> {
  const me = sameId(target.id)
  const boxes = await deviceIds({ userId: me, box: { $exists: true } })
  const theirs = (field: string) => ({ [field]: me, deviceId: { $nin: boxes } })
  const trusts = { $or: [theirs('ownerId'), { actorId: me }] }

  return [
    ...['agent_device_access_audit', 'agent_device_exec_audit'].map((name) => ({
      collection: name,
      filter: {
        $or: [theirs('ownerUserId'), { actorUserId: me }, { conversationOwnerUserId: me }],
      },
    })),
    { collection: 'agent_device_runtime_sessions', filter: theirs('ownerUserId') },
    { collection: 'agent_device_join_tokens', filter: theirs('userId') },
    { collection: 'agent_device_share_trusts', filter: trusts },
    { collection: 'agent_device_share_approvals', filter: trusts },
    {
      collection: 'agent_runtime_metric_samples',
      filter: {
        runtimeId: {
          $regex: teamPrefix(`local_${target.id}_`),
          $nin: boxes.map((id) => `local_${target.id}_${id}`),
        },
      },
    },
    { collection: 'runtime_login_attempts', filter: { userId: me } },
    { collection: 'agent_devices_forgotten', filter: { userId: me } },
    { collection: devices, filter: own(target) },
  ]
}

const left = async (target: Target) => ({
  ...(await countSteps(await steps(target))),
  [`${devices}.reach`]: await collection(devices).countDocuments(reach(target)),
})

async function cutOff(userId: string, deviceId: string) {
  await revokeAgentDeviceCredential(userId, deviceId)
  await tunnelBus().publish(
    holderChannel(userId, deviceId),
    JSON.stringify({ t: 'revoke' } satisfies HolderMessage),
  )
}

export const accountComputers: Domain = {
  name: 'account-computers',
  kind: 'account',
  collections: [
    devices,
    'agent_devices_forgotten',
    'agent_device_access_audit',
    'agent_device_exec_audit',
    'agent_device_join_tokens',
    'agent_device_runtime_sessions',
    'agent_device_share_approvals',
    'agent_device_share_trusts',
    'agent_runtime_metric_samples',
    'runtime_login_attempts',
  ],
  discover: async (target) => ({
    counts: await left(target),
    refs: {
      teams: (await livingTeams(target)).map((id) => ({ id })),
      computers: (await deviceIds(own(target))).map((id) => ({ id })),
    },
  }),
  effects: (target, manifest) => [
    ...(manifest.refs?.teams ?? []).map(({ id }) => ({
      key: `leave:${id!}`,
      run: async () => {
        await revokeDepartedMember(id!, target.id, { actorUserId: target.id, via: 'team_leave' })

        return true
      },
    })),
    {
      key: `sign-ins:${target.id}`,
      run: async () => {
        await endSignInsOf(target.id)

        return true
      },
    },
    ...(manifest.refs?.computers ?? []).map(({ id }) => ({
      key: `computer:${id!}`,
      run: async () => {
        await cutOff(target.id, id!)

        return true
      },
    })),
  ],
  erase: async (target, _manifest, session) => runSteps(await steps(target), session),
  residue: left,
  // Access given again, or a computer that registered, after the effects ran: they run again.
  stale: async (target, manifest) => {
    const known = new Set((manifest.refs?.teams ?? []).map((ref) => ref.id))

    return (
      (await collection(devices).countDocuments(reach(target))) > 0 ||
      (await livingTeams(target)).some((id) => !known.has(id))
    )
  },
}
