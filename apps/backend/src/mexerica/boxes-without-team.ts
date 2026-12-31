// The cloud computers whose team was deleted or no longer exists, for the server operator to
// review. It only reads: nothing here writes to the database or changes a machine.
import { ObjectId } from 'mongodb'

import { agentDevices } from '@/lib/agent/devices/store'
import { teams } from '@/lib/identity/shared'

import { cloudMachines } from './box-drivers/machines'
import { boxDepartures } from './team-data/origin/box-departures'
import { jobs } from './team-data/origin/store'
import { TEAM_RETENTION_MS } from './team-data/retention'

/** A machine as the provider lists it on the server's own account. */
export type ListedMachine = { sandboxId: string; state: string; metadata: Record<string, string> }

type Found = {
  /** Where it is recorded: a computer's row, a deleted Box's record, or only at the provider. */
  source: 'computer' | 'deleted-box' | 'cloud-machine' | 'provider'
  teamId?: string
  provider: string
  account: 'server' | 'team'
  machineId?: string
  deviceId?: string
}

export type BoxWithoutTeam = Found & {
  team: 'deleted' | 'missing' | 'unlabelled'
  /** As the provider reports it; `not-listed` is gone there, `unknown` was not asked. */
  state: string
  deletedAt?: Date
  /** When the server's own erasure of the team is due. */
  erasureDueAt?: Date
  /** The erasure's progress, with the reason it waits. */
  erasure?: string
}

async function recorded(): Promise<Found[]> {
  const projection = { deviceId: 1, box: 1 }
  const [rows, gone, others] = await Promise.all([
    agentDevices()
      .find({ box: { $exists: true }, 'box.provider': { $ne: 'k8s' } }, { projection })
      .toArray(),
    boxDepartures().find({}, { projection }).toArray(),
    cloudMachines()
      .find({}, { projection: { teamId: 1, provider: 1, machineId: 1, accountId: 1, deviceId: 1 } })
      .toArray(),
  ])
  const boxes = (
    source: Found['source'],
    list: Pick<(typeof gone)[number], 'deviceId' | 'box'>[],
  ) =>
    list.map(({ deviceId, box }): Found => ({
      source,
      teamId: box.teamId,
      provider: box.provider,
      account: box.accountId ? 'team' : 'server',
      ...(box.sandboxId ? { machineId: box.sandboxId } : {}),
      deviceId,
    }))

  return [
    ...boxes(
      'computer',
      rows.flatMap(({ deviceId, box }) => (box ? [{ deviceId, box }] : [])),
    ),
    ...boxes('deleted-box', gone),
    ...others.map(({ teamId, provider, machineId, accountId, deviceId }): Found => ({
      source: 'cloud-machine',
      teamId,
      provider,
      account: accountId ? 'team' : 'server',
      machineId,
      ...(deviceId ? { deviceId } : {}),
    })),
  ]
}

const onServerAccount = (box: Found) => box.provider === 'instabox' && box.account === 'server'

/** `machines` is every machine on the server's own account; undefined when it has none. */
export async function boxesWithoutTeam(machines?: ListedMachine[]): Promise<BoxWithoutTeam[]> {
  const known = await recorded()
  const same = (box: Found, machine: ListedMachine) =>
    onServerAccount(box) &&
    (box.machineId
      ? box.machineId === machine.sandboxId
      : box.deviceId === machine.metadata.deviceId)
  const unrecorded = (machines ?? [])
    .filter((machine) => !known.some((box) => same(box, machine)))
    .map(({ sandboxId, metadata: { teamId, deviceId } }): Found => ({
      source: 'provider',
      ...(teamId ? { teamId } : {}),
      provider: 'instabox',
      account: 'server',
      machineId: sandboxId,
      ...(deviceId ? { deviceId } : {}),
    }))
  const all = [...known, ...unrecorded]
  const ids = [...new Set(all.flatMap(({ teamId }) => (teamId ? [teamId] : [])))]
  const found = await teams()
    .find(
      { _id: { $in: ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) } },
      { projection: { deletedAt: 1 } },
    )
    .toArray()
  const byId = new Map(found.map((team) => [team._id.toHexString(), team]))
  const erasures = new Map(
    (
      await jobs()
        .find({ kind: 'team', identity: { $in: ids } })
        .toArray()
    ).map((job) => [
      job.identity,
      [job.state, job.hold?.reason, job.hold?.detail].filter(Boolean).join(': '),
    ]),
  )

  return all.flatMap((box): BoxWithoutTeam[] => {
    const team = box.teamId ? byId.get(box.teamId.toLowerCase()) : undefined

    if (team && !team.deletedAt) return []
    const erasure = box.teamId ? erasures.get(box.teamId) : undefined
    const machine = machines?.find((listed) => same(box, listed))

    return [
      {
        ...box,
        team: team ? 'deleted' : box.teamId ? 'missing' : 'unlabelled',
        state: machine?.state ?? (machines && onServerAccount(box) ? 'not-listed' : 'unknown'),
        ...(team?.deletedAt
          ? {
              deletedAt: team.deletedAt,
              erasureDueAt: new Date(team.deletedAt.getTime() + TEAM_RETENTION_MS),
            }
          : {}),
        ...(erasure ? { erasure } : {}),
      },
    ]
  })
}
