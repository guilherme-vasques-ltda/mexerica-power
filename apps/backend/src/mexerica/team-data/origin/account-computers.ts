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

/** Someone else's computers whose lists name the person, in any team, deleted ones included. */
const granted = ({ id }: Target) => ({
  userId: { $not: sameId(id) },
  $or: [{ 'access.userIds': id }, { 'access.managerIds': id }],
})

/**
 * What the effects ended and must not find again. A cloud computer in a team the person owns goes
 * with that team, 30 days after it was deleted, so it is not counted here.
 */
const unfinished = ({ id }: Target, teams: string[]) => ({
  $or: [
    { signIns: { $elemMatch: { userId: id, endedAt: { $exists: false } } } },
    { 'box.createdBy': id, 'box.teamId': { $in: teams }, 'box.provider': { $ne: 'k8s' } },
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
    // Only the records of their own computers. What they did on someone else's is that owner's
    // history too: it stays its 90 days, under the neutral name the account now has.
    { collection: 'agent_device_access_audit', filter: theirs('ownerUserId') },
    { collection: 'agent_device_exec_audit', filter: theirs('ownerUserId') },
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
  [`${devices}.granted`]: await collection(devices).countDocuments(granted(target)),
  [`${devices}.unfinished`]: await collection(devices).countDocuments(
    unfinished(target, await livingTeams(target)),
  ),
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
  async erase(target, _manifest, session) {
    await runSteps(await steps(target), session)
    // Leaving a team ends these with an audit; a team already deleted never did.
    await collection(devices).updateMany(
      granted(target),
      {
        $pull: {
          'access.$[].userIds': target.id,
          'access.$[].managerIds': target.id,
        } as never,
      },
      { session },
    )
  },
  residue: left,
  // Only a team the manifest does not name, which leaving it settles: found once, never again.
  stale: async (target, manifest) => {
    const known = new Set((manifest.refs?.teams ?? []).map((ref) => ref.id))

    return (await livingTeams(target)).some((id) => !known.has(id))
  },
}
