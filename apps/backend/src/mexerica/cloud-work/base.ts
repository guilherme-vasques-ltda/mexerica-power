// A person's own computer in the cloud, which they ask for and only they remove. It is a cloud
// computer like the others, on the same hours and limits, but of the person instead of one piece of
// work: it keeps its files from one Task to the next, sleeps with its disk, and is turned on now and
// then, since the provider only promises the disk for 14 days. Nothing here ever deletes it.
import { agentConversations } from '@/lib/agent/db/shared'
import { onDevice } from '@/lib/agent/deliver-waiting-answers'
import { agentDevices } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { cloudMachines } from '../box-drivers/machines'

import { cloudAvailability, cloudReason } from './availability'
import { baseWork, isBase } from './base-work'
import { startCloudComputer } from './computer'
import { cloudDeviceId, cloudWorkRuntime, plantNamed, removeCloudDevice } from './device'
import { unavailable } from './place'
import { lastSpans, monthStart, openSpanOf, secondsSince, spansOf } from './spans'

import type { CloudMachine } from '../box-drivers/machines'
import type { CloudWorkOwner } from './computer'
import type { CloudWorkDeps } from './deps'
import type { CloudWorkSpan } from './spans'

const DAY_MS = 24 * 60 * 60_000

/** Turned on this long after it was last on, which leaves days to try again. */
export const RENEW_AFTER_MS = 10 * DAY_MS
/** A day of tries later its person is told, with three left to do something about it. */
const TOLD_AFTER_MS = 11 * DAY_MS
const DISK_MS = 14 * DAY_MS
/** A start that fails uses hours too: each one waits twice as long as the one before, and after these
 * only its person's message starts it. */
const RENEW_TRIES = 4
const RETRY_MS = 60 * 60_000

type Person = { teamId: string; userId: string }

export type CloudBase = {
  runtimeId: string
  deviceId: string
  name: string
  state: 'on' | 'asleep'
  starting?: true
  failed?: true
  /** When a Task of it last had something going on. */
  usedAt?: string
  /** That Task, where its files are seen. */
  lastTaskId?: string
  /** Hours on this month. */
  hours: number
  /** Its person is no longer in its team: all that is left is to remove it. */
  left?: true
  /** It could not be turned on in time: from then on its files may be lost. */
  atRisk?: string
}

const exists = () =>
  new AppError(409, 'cloud_base_exists', 'You already have a base computer. Remove it first.')

const ownerOf = ({ teamId, userId }: Person): CloudWorkOwner => ({
  teamId,
  userId,
  workId: baseWork(userId),
})

const deviceOf = (userId: string) =>
  agentDevices().findOne({ userId, 'cloudWork.workId': baseWork(userId) })

/** One each, so a base in another team also stands in the way of a new one. */
export const hasCloudBase = async (userId: string) => (await deviceOf(userId)) !== null

/** Since when its disk has only the provider's word. */
const restingSince = async (row: CloudMachine) =>
  ((await lastSpans(row._id)).on?.to ?? row.createdAt).getTime()

export async function cloudBase(
  person: Person,
  deps: Pick<CloudWorkDeps, 'now' | 'isMember'>,
): Promise<CloudBase | undefined> {
  const { userId } = person
  const device = await deviceOf(userId)

  if (!device?.cloudWork) return undefined
  const { teamId } = device.cloudWork
  const left = !(await deps.isMember(userId, teamId))

  if (teamId !== person.teamId && !left) return undefined
  const row = await cloudMachines().findOne({ workId: baseWork(userId) })
  const now = deps.now()
  const month = monthStart(now)
  const [span, spans, latest, since] = await Promise.all([
    row && openSpanOf(row._id),
    row ? spansOf(row._id, month) : [],
    agentConversations().findOne(onDevice(userId, device.deviceId), {
      sort: { lastActiveAt: -1 },
      projection: { lastActiveAt: 1, sessionId: 1 },
    }),
    row && restingSince(row),
  ])
  const seconds = spans.reduce(
    (sum, one) =>
      sum + secondsSince(!one.to && one.until > now ? { ...one, until: now } : one, month),
    0,
  )

  return {
    runtimeId: cloudWorkRuntime(ownerOf({ teamId, userId })),
    deviceId: device.deviceId,
    name: device.label,
    state: span ? 'on' : 'asleep',
    ...(span && !span.readyAt ? { starting: true } : {}),
    ...(!span && device.cloudWork.failedAt ? { failed: true } : {}),
    ...(latest?.lastActiveAt ? { usedAt: latest.lastActiveAt.toISOString() } : {}),
    ...(latest ? { lastTaskId: latest.sessionId } : {}),
    hours: seconds / 3_600,
    ...(left ? { left } : {}),
    ...(since && !span && now.getTime() - since >= TOLD_AFTER_MS
      ? { atRisk: new Date(since + DISK_MS).toISOString() }
      : {}),
  }
}

/** Only ever asked for by its person. One each, whatever teams they are in. */
export async function createCloudBase(
  person: Person,
  name: string,
  deps: CloudWorkDeps,
): Promise<void> {
  const owner = ownerOf(person)
  const before = await deviceOf(person.userId)

  // One whose first start failed has nothing in it, and is asked for again.
  if (before) {
    const row = await deps.lifecycle.machines.findByWork(owner.workId)

    if (!before.cloudWork?.failedAt || row || before.cloudWork.teamId !== person.teamId)
      throw exists()
  }
  const { available, reason } = await cloudAvailability(person, deps)

  if (!available) throw unavailable(reason ?? 'off')
  const planted = await plantNamed(owner, deps.now(), name)

  if (!planted.made && !before) throw exists()
  try {
    const start = await startCloudComputer(owner, deps)

    if ('refused' in start) throw unavailable(cloudReason(start.refused))
  } catch (error) {
    if (planted.made) await removeCloudDevice(owner)
    throw error
  }
}

/** The Tasks there, which wait for it together. */
export async function sessionsOnBase(owner: CloudWorkOwner): Promise<string[]> {
  const rows = await agentConversations()
    .find(onDevice(owner.userId, cloudDeviceId(owner)), { projection: { sessionId: 1 } })
    .toArray()

  return rows.map(({ sessionId }) => sessionId)
}

/** On only to keep its disk, with nothing asked of it since. Connecting counts as a use, and comes
 * before it is ready. */
export const onlyRenewed = (
  row: CloudMachine,
  { from, readyAt }: Pick<CloudWorkSpan, 'from' | 'readyAt'>,
  lastUse: number,
) =>
  row.renewedAt !== undefined &&
  row.renewedAt >= from &&
  readyAt !== undefined &&
  lastUse <= readyAt.getTime()

/** Whether another start is due, by those that failed since it was last on. */
async function mayTry(cloudMachineId: string, since: number, now: Date): Promise<boolean> {
  const ends = (await spansOf(cloudMachineId, new Date(since))).map(({ to }) => to?.getTime() ?? 0)

  return (
    !ends.length ||
    (ends.length < RENEW_TRIES &&
      now.getTime() - Math.max(...ends) >= RETRY_MS * 2 ** (ends.length - 1))
  )
}

async function renew(row: CloudMachine, deps: CloudWorkDeps): Promise<void> {
  const { _id, teamId, userId, workId } = row

  if (!workId || (await openSpanOf(_id))) return
  const now = deps.now()
  const since = await restingSince(row)

  if (now.getTime() - since < RENEW_AFTER_MS) return
  if (now.getTime() - since < DISK_MS && (await mayTry(_id, since, now))) {
    const start = (await deps.isMember(userId, teamId))
      ? await startCloudComputer({ workId, teamId, userId }, deps)
      : { refused: 'off' as const }

    if (!('refused' in start)) {
      await deps.lifecycle.machines.setRenewed(_id, deps.now())
      logEvent('info', 'mexerica.cloud_work.base_renewed', {
        team_id: teamId,
        cloud_machine_id: _id,
      })

      return
    }
  }
  if (now.getTime() - since < TOLD_AFTER_MS || row.riskTold?.getTime() === since) return
  // Told first: a server that stops in between tells them again.
  await deps.tellBaseAtRisk({
    userId,
    teamId,
    from: new Date(since + DISK_MS),
    key: `${_id}-${String(since)}`,
  })
  await cloudMachines().updateOne({ _id }, { $set: { riskTold: new Date(since) } })
}

/** Each on its own: one that cannot be read now is looked at again the next minute. */
export async function renewBases(rows: CloudMachine[], deps: CloudWorkDeps): Promise<void> {
  for (const row of rows) {
    if (!isBase(row) || !row.deviceId || row.endingAt) continue
    await renew(row, deps).catch((error: unknown) => {
      logError('mexerica.cloud_work.base_renew_failed', error, {
        team_id: row.teamId,
        cloud_machine_id: row._id,
      })
    })
  }
}
