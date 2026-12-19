import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { requireRecentVerification } from '@/lib/identity/step-up'

import { accountDeletionRequested } from '../key-store'
import { voicePreferenceCollection } from '../speech-voices'

import { requestTeam } from './relay-deps'

import type { DelegateWait } from './berga-delegate-store'
import type { AuthedEnv, OwnedBot } from '@/mexerica/bot-storage/access'
import type { Context } from 'hono'

/**
 * What a person allows the Berga to do by voice in one call, given before the drive, in the app,
 * signed in and with the phone in hand: which team, which of their own Bots, which kinds of action
 * and for how long. A voice in a call proves nobody, so nothing said there gives, widens or renews
 * this: a "yes" in the call only confirms one action inside what was allowed here. It lapses by
 * itself, serves the first call that takes it and no other, and ends with that call.
 *
 * It is kept beside the person's other voice choices, so the account's deletion removes it with
 * them. This module only keeps and reads it; it allows nothing by itself.
 */

export const BERGA_DRIVE_VERSION = 1
/** The kinds of action that can be allowed: a private task, and a simple event of the person's own. */
export const BERGA_DRIVE_ACTIONS = ['task', 'event'] as const
/** The kinds offered and taken today. A private task has no voice path yet, so it is not offered. */
export const BERGA_DRIVE_OFFERED: readonly BergaDriveAction[] = ['event']
/** How long it may last, in minutes. */
export const BERGA_DRIVE_MINUTES = [15, 30, 60] as const
/** Bots one permission may name. */
export const BERGA_DRIVE_BOTS_MAX = 12

export type BergaDriveAction = (typeof BERGA_DRIVE_ACTIONS)[number]

export type BergaDrive = {
  version: number
  teamId: string
  bots: string[]
  actions: BergaDriveAction[]
  grantedAt: Date
  expiresAt: Date
  /** The one call it serves, once a call took it. */
  callId?: string
  /** The request waiting for that call's yes, and how many it confirmed (berga-delegate-store.ts). */
  waiting?: DelegateWait
  confirmed?: number
}

export type BergaDriveStore = {
  /** What is kept, lapsed or not. */
  read(userId: string): Promise<BergaDrive | null>
  give(userId: string, drive: BergaDrive): Promise<void>
  /** Takes it back; with a call, only when it is that call's. */
  end(userId: string, callId?: string): Promise<void>
  /**
   * Ties it to a call and answers it, in one write: only the current version, in this team, not
   * lapsed, and free or already this call's. Any other call, before or after, gets null.
   */
  take(userId: string, call: { id: string; teamId: string }, now: Date): Promise<BergaDrive | null>
}

export function mongoBergaDriveStore(
  deletionRequested = accountDeletionRequested,
): BergaDriveStore {
  return {
    read: async (userId) =>
      (
        await voicePreferenceCollection().findOne(
          { _id: userId },
          { projection: { bergaDrive: 1 } },
        )
      )?.bergaDrive ?? null,
    give: async (userId, drive) => {
      await voicePreferenceCollection().updateOne(
        { _id: userId },
        { $set: { bergaDrive: drive, updatedAt: new Date() } },
        { upsert: true },
      )
      if (!(await deletionRequested(userId))) return
      await voicePreferenceCollection().deleteOne({ _id: userId })
      throw new AppError(409, 'account_deletion_pending', 'This account is being deleted')
    },
    end: async (userId, callId) => {
      await voicePreferenceCollection().updateOne(
        { _id: userId, ...(callId ? { 'bergaDrive.callId': callId } : {}) },
        { $unset: { bergaDrive: '' } },
      )
    },
    take: async (userId, call, now) =>
      (
        await voicePreferenceCollection().findOneAndUpdate(
          {
            _id: userId,
            'bergaDrive.version': BERGA_DRIVE_VERSION,
            'bergaDrive.teamId': call.teamId,
            'bergaDrive.expiresAt': { $gt: now },
            $or: [{ 'bergaDrive.callId': { $exists: false } }, { 'bergaDrive.callId': call.id }],
          },
          { $set: { 'bergaDrive.callId': call.id } },
          { returnDocument: 'after', projection: { bergaDrive: 1 } },
        )
      )?.bergaDrive ?? null,
  }
}

/** What is in force now: the current version and not lapsed. */
export const bergaDriveLive = (drive: BergaDrive | null, now: Date) =>
  drive?.version === BERGA_DRIVE_VERSION && drive.expiresAt > now ? drive : null

type Ctx = Context<AuthedEnv>

/**
 * Refuses unless this sign-in was verified a moment ago: signed in to, or a code from the second
 * factor entered, within the server's own window. Being signed in is not that.
 */
export type RecentSignIn = (userId: string, signInId: string | undefined) => Promise<void>

/** What the routes and a call share, each replaced by a test. */
export type BergaDriveOptions = { drive?: BergaDriveStore; recentSignIn?: RecentSignIn }

export type BergaDriveDeps = {
  drive: BergaDriveStore
  recentSignIn?: RecentSignIn
  ownedBot: (c: Ctx, botId: string) => Promise<OwnedBot | null>
  now: () => Date
}

const view = (drive: BergaDrive | null) => ({
  version: BERGA_DRIVE_VERSION,
  actions: BERGA_DRIVE_OFFERED,
  minutes: BERGA_DRIVE_MINUTES,
  ...(drive
    ? {
        active: {
          teamId: drive.teamId,
          bots: drive.bots,
          actions: drive.actions,
          expiresAt: drive.expiresAt.toISOString(),
          used: drive.callId !== undefined,
        },
      }
    : {}),
})

const strings = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((item) => typeof item === 'string' && item.length > 0)
    ? [...new Set(value as string[])]
    : null

/**
 * Reads, gives and takes back the permission, by the person signed in to an app (routes.ts): never
 * a CLI token, a Bot or a run. With the server switch off the routes answer as on a server without
 * them, and keep nothing. Giving it needs the current version, the person saying they know
 * that anyone heard in the car may confirm, and a sign-in verified a moment ago; the team is the one the request is made in, and every
 * Bot named has to be the person's own there.
 */
export function bergaDriveRoutes(released: (c: Ctx) => boolean, deps: BergaDriveDeps) {
  const app = new Hono<AuthedEnv>()

  app.use('*', async (c, next) => {
    if (!released(c)) throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.get('/', async (c) =>
    c.json(view(bergaDriveLive(await deps.drive.read(c.get('userId')), deps.now()))),
  )
  app.put('/', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const actions = strings(body?.actions)
    const bots = strings(body?.bots)
    const minutes = BERGA_DRIVE_MINUTES.find((value) => value === body?.minutes)

    if (body?.version !== BERGA_DRIVE_VERSION)
      throw new AppError(409, 'voice_berga_drive_changed', 'This choice changed; read it again')
    if (
      body.heard !== true ||
      !minutes ||
      !actions?.length ||
      !bots ||
      bots.length > BERGA_DRIVE_BOTS_MAX ||
      !actions.every((action) => (BERGA_DRIVE_OFFERED as readonly string[]).includes(action))
    )
      throw new AppError(
        400,
        'invalid_request',
        'Say what the Berga may do, with whom and for how long',
      )
    const teamId = await requestTeam(c)

    if (!teamId) throw new AppError(400, 'invalid_request', 'Say which team this is for')
    const owned = await Promise.all(bots.map((bot) => deps.ownedBot(c, bot)))

    if (owned.some((bot) => bot?.teamId !== teamId))
      throw new AppError(404, 'not_found', 'Bot not found')
    // Asked of every account, with or without a second factor, and last: only a whole choice asks.
    await (
      deps.recentSignIn ?? ((userId, signInId) => requireRecentVerification(userId, signInId, true))
    )(c.get('userId'), c.get('sessionId'))
    const now = deps.now()
    const drive: BergaDrive = {
      version: BERGA_DRIVE_VERSION,
      teamId,
      bots,
      actions: actions as BergaDriveAction[],
      grantedAt: now,
      expiresAt: new Date(now.getTime() + minutes * 60_000),
    }

    await deps.drive.give(c.get('userId'), drive)

    return c.json(view(drive))
  })
  app.delete('/', async (c) => {
    await deps.drive.end(c.get('userId'))

    return c.json(view(null))
  })

  return app
}

/** Mounts the routes on the voice app; the permission is kept in the database unless a test passes its own store. */
export function mountBergaDrive(
  app: { route: (path: string, routes: Hono<AuthedEnv>) => unknown },
  released: (c: Ctx) => boolean,
  deps: Omit<BergaDriveDeps, 'drive'> & BergaDriveOptions,
) {
  app.route(
    '/relay/berga-drive',
    bergaDriveRoutes(released, { ...deps, drive: deps.drive ?? mongoBergaDriveStore() }),
  )
}
