// The Desktop asks here which skill pack updates the signed-in person has not
// seen yet, shows them as system notifications, then marks them seen. Mounted at
// /mexerica-skill-packs; off (404) unless MEXERICA_SKILL_PACKS is set.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity/teams'
import { zv } from '@/lib/validate'
import { requireAuth } from '@/middleware/auth/core'

import { skillPacksEnabled } from './flag'
import { fromPack, SKILL_PACK_SOURCES } from './sources'
import { storedScopeOrigins } from './stored-origins'
import { scopeUpdates, startSkillPackWatch } from './watch'

import type { PackOrigin } from './provenance'
import type { ScopeUpdate } from './watch'
import type { AuthVariables } from '@/middleware/auth'

/** A notice is seen for one commit: a newer commit is news again. */
export type SeenNotice = { id: string; latestCommit: string }

export type NoticeDeps = {
  pending: (userId: string) => Promise<ScopeUpdate[]>
  member: (userId: string, teamId: string) => Promise<boolean>
  origins: (scope: string) => Promise<PackOrigin[]>
  markSeen: (userId: string, seen: SeenNotice[]) => Promise<void>
}

const defaults: NoticeDeps = {
  pending: (userId) =>
    scopeUpdates()
      .find({ userIds: userId, seenBy: { $ne: userId } })
      .limit(100)
      .toArray(),
  member: async (userId, teamId) => (await getTeamMembership(userId, teamId)) !== null,
  origins: storedScopeOrigins,
  markSeen: async (userId, seen) => {
    await scopeUpdates().bulkWrite(
      seen.map(({ id, latestCommit }) => ({
        updateOne: {
          filter: { _id: id, userIds: userId, latestCommit },
          update: { $addToSet: { seenBy: userId } },
        },
      })),
    )
  },
}

/** Skills of `update` still behind its latest commit: an update applied meanwhile clears them. */
export function stillBehind(
  update: Pick<ScopeUpdate, 'names' | 'latestCommit'>,
  origins: PackOrigin[],
) {
  return origins
    .filter((o) => update.names.includes(o.name) && o.commitSha !== update.latestCommit)
    .map((o) => o.name)
    .sort((a, b) => a.localeCompare(b))
}

export async function unseenNotices(userId: string, deps: NoticeDeps = defaults) {
  const notices = []

  for (const update of await deps.pending(userId)) {
    const pack = SKILL_PACK_SOURCES.find((source) => source.id === update.packId)

    if (!pack || !(await deps.member(userId, update.teamId))) continue
    const origins = await deps.origins(update.scope)
    const names = stillBehind(
      update,
      origins.filter((origin) => fromPack(origin, pack)),
    )

    if (names.length === 0) continue
    notices.push({
      id: update._id,
      teamId: update.teamId,
      packId: pack.id,
      title: pack.title,
      personal: update.scope.includes('/users/'),
      latestCommit: update.latestCommit,
      count: names.length,
    })
  }

  return notices
}

/** Marks seen only notices this person could read now: their teams, as the token allows. */
export async function markNoticesSeen(userId: string, seen: SeenNotice[], deps: NoticeDeps) {
  const key = (n: SeenNotice) => `${n.id}@${n.latestCommit}`
  const visible = new Set((await unseenNotices(userId, deps)).map(key))
  const allowed = seen.filter((n) => visible.has(key(n)))

  if (allowed.length > 0) await deps.markSeen(userId, allowed)
}

export function createSkillPackNoticeRoutes(
  enabled: () => boolean = skillPacksEnabled,
  deps: NoticeDeps = defaults,
) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', requireAuth, async (_c, next) => {
    if (!enabled())
      throw new AppError(404, 'mexerica_skill_packs_disabled', 'This server does not support this')
    await next()
  })

  app.get('/notices', async (c) => c.json({ notices: await unseenNotices(c.get('userId'), deps) }))

  app.post(
    '/notices/seen',
    zv(
      'json',
      z.object({
        notices: z
          .array(
            z.object({
              id: z.string().min(1).max(300),
              latestCommit: z.string().regex(/^[0-9a-f]{40}$/),
            }),
          )
          .min(1)
          .max(100),
      }),
    ),
    async (c) => {
      await markNoticesSeen(c.get('userId'), c.req.valid('json').notices, deps)

      return c.body(null, 204)
    },
  )

  return app
}

// The watch starts with the server, as the other Mexerica sweeps do: its timers
// never hold the process open and each round does nothing while the flag is off.
startSkillPackWatch(skillPacksEnabled)
