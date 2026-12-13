// Where an account is signed in and which computers an account or a team reaches. Enough to
// diagnose access: which app, when, from which country, and each computer's kind and last
// report. Never an address, a city, a session secret or the names people give their computers.
import { agentDevices } from '@/lib/agent/devices/store'
import { userSessions } from '@/lib/identity/sessions'

export type GestaoSession = {
  id: string
  /** The app's own name and version when it sent one; null otherwise. */
  client: string | null
  country: string | null
  createdAt: string
  lastUsedAt: string
  expiresAt: string
}

export type GestaoComputer = {
  id: string
  kind: 'box' | 'computer'
  platform: string
  model: string | null
  /** When its host last reported in; null when it never joined. */
  lastSeenAt: string | null
  createdAt: string | null
}

export type GestaoAccess = { sessions: GestaoSession[] | null; computers: GestaoComputer[] }

const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : null)

/** The app's own name and version, as `name/1.2.3`; anything else a client sent is not shown. */
const CLIENT = /^[a-z][a-z0-9-]{0,39}\/\d{1,4}\.\d{1,4}\.\d{1,6}(?:[-+][a-z0-9.]{1,20})?$/i

export const clientShown = (value: unknown) =>
  typeof value === 'string' && CLIENT.test(value) ? value : null
const MAX = 200

export async function accessOf(
  subject: { kind: 'account' | 'team'; id: string },
  now = new Date(),
): Promise<GestaoAccess> {
  const devices = await agentDevices()
    .find(
      subject.kind === 'account'
        ? { userId: subject.id }
        : { $or: [{ 'access.teamId': subject.id }, { 'box.teamId': subject.id }] },
      { projection: { platform: 1, model: 1, box: 1, lastSeenAt: 1, createdAt: 1 } },
    )
    .sort({ lastSeenAt: -1 })
    .limit(MAX)
    .toArray()
  const computers = devices.map((device) => ({
    id: device._id.toHexString(),
    kind: device.box ? ('box' as const) : ('computer' as const),
    platform: device.platform,
    model: device.model ?? null,
    lastSeenAt: iso(device.lastSeenAt),
    createdAt: iso(device.createdAt),
  }))

  if (subject.kind === 'team') return { sessions: null, computers }
  const open = await userSessions()
    .find(
      { userId: subject.id, expiresAt: { $gt: now } },
      { projection: { client: 1, country: 1, createdAt: 1, lastUsedAt: 1, expiresAt: 1 } },
    )
    .sort({ lastUsedAt: -1 })
    .limit(MAX)
    .toArray()

  return {
    sessions: open.map((session) => ({
      id: session._id.toHexString(),
      client: clientShown(session.client),
      country: session.country ?? null,
      createdAt: session.createdAt.toISOString(),
      lastUsedAt: session.lastUsedAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
    })),
    computers,
  }
}
