// Skill links, mounted at /teams/:teamId/mexerica-skill-links. On unless
// MEXERICA_SKILL_LINKS=false; announced on /capabilities, so an app asks before
// showing links and a server without them answers 404.
import { Hono } from 'hono'
import { z } from 'zod'

import { SKILL_ORIGINS_COLLECTION, skillOriginId } from '@/lib/agent/skill-store/github/origin'
import { config } from '@/config'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { appSessionGate, requireRole, scopeOf } from '../skill-packs/scope-gates'
import { holdSkillPackSkills, storedScopeOrigins } from '../skill-packs/stored-origins'

import { linkSkill } from './link'
import {
  LINK_MODES,
  linkId,
  modeOf,
  notApplying,
  pendingUpdate,
  skillLinks,
  teamOfScope,
} from './store'
import { startSkillLinkWatch } from './watch'

import type { ScopeVariables as Variables } from '../skill-packs/scope-gates'
import type { LinkMode } from './store'

export const skillLinksEnabled = () => config.mexericaSkillLinks.enabled

/** What this server supports, the key present only when on: an old app reads nothing. */
export const skillLinkCapabilities = (enabled: boolean) => (enabled ? { skillLinks: 1 } : {})

const name = z.string().trim().min(1).max(200)
const sha = z.string().regex(/^[0-9a-f]{40}$/)
const modeSchema = z.object({ name, mode: z.enum(LINK_MODES) })
const skipSchema = z.object({ name, commit: sha })
const nameSchema = z.object({ name })
const linkSchema = z.object({ name, source: z.string().trim().min(1).max(500) })

const requireAppSession = appSessionGate('skill links')

export type SkillLinkDTO = {
  name: string
  repo: string
  ref: string | null
  path: string
  commitSha: string
  /** Installed by a skill pack: its updates come through the pack. */
  fromPack: boolean
  mode: LinkMode
  update: {
    latestCommit: string
    changes: { added: string[]; changed: string[]; removed: string[] }
    executables: string[]
  } | null
  missing: boolean
  checkedAt: string | null
}

export async function listSkillLinks(scope: string): Promise<SkillLinkDTO[]> {
  const origins = await storedScopeOrigins(scope)
  const links = new Map(
    (await skillLinks().find({ scope }).toArray()).map((link) => [link._id, link]),
  )

  return origins
    .map((origin) => {
      const link = links.get(linkId(origin.scope, origin.name))
      // A check made before the skill was last installed, linked or updated tells nothing now.
      const current = link?.checkedAt && link.checkedAt >= origin.installedAt ? link : null

      return {
        name: origin.name,
        repo: origin.repo,
        ref: origin.ref,
        path: origin.path,
        commitSha: origin.commitSha,
        fromPack: Boolean(origin.packId),
        mode: modeOf(link),
        update: origin.packId ? null : pendingUpdate(current),
        missing: Boolean(current?.missing),
        checkedAt: link?.checkedAt?.toISOString() ?? null,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

async function setLink(scope: string, skill: string, fields: Record<string, unknown>) {
  const teamId = teamOfScope(scope)

  if (!teamId) throw new AppError(400, 'invalid_input', 'Unknown skill scope')
  if (
    !(await db()
      .collection(SKILL_ORIGINS_COLLECTION)
      .findOne({ _id: skillOriginId(scope, skill) } as never))
  )
    throw new AppError(404, 'skill_not_linked', 'This skill is not linked to GitHub')
  try {
    await skillLinks().updateOne(
      { _id: linkId(scope, skill), ...notApplying() },
      { $set: fields, $setOnInsert: { scope, teamId, name: skill } },
      { upsert: true },
    )
  } catch (error) {
    // The link exists but an automatic update holds it: the upsert's insert collides.
    if ((error as { code?: number }).code === 11000) throw updatingNow()
    throw error
  }
}

const updatingNow = () =>
  new AppError(409, 'skill_link_updating', 'This skill is updating now; try again in a moment')

/** Forgets the link's choices, unless an automatic update holds it now. */
async function dropLink(scope: string, skill: string) {
  const id = linkId(scope, skill)
  const { deletedCount } = await skillLinks().deleteOne({ _id: id, ...notApplying() })

  if (deletedCount === 0 && (await skillLinks().countDocuments({ _id: id })) > 0)
    throw updatingNow()
}

export function createSkillLinkRoutes(enabled: () => boolean = skillLinksEnabled) {
  const app = new Hono<{ Variables: Variables }>()

  app.get('/capabilities', (c) => c.json(skillLinkCapabilities(enabled())))

  app.use('*', async (c, next) => {
    if (!enabled())
      throw new AppError(404, 'mexerica_skill_links_disabled', 'This server does not support this')
    await next()
  })

  app.get('/', async (c) => c.json({ links: await listSkillLinks(scopeOf(c)) }))

  app.put(
    '/mode',
    requireAppSession,
    requireRole('ADMINISTRATOR', 'EDITOR'),
    zv('json', modeSchema),
    async (c) => {
      const input = c.req.valid('json')

      await setLink(scopeOf(c), input.name, {
        mode: input.mode,
        autoBy: input.mode === 'auto' ? c.get('userId') : null,
      })

      return c.json({ ok: true })
    },
  )

  app.post(
    '/skip',
    requireAppSession,
    requireRole('ADMINISTRATOR', 'EDITOR'),
    zv('json', skipSchema),
    async (c) => {
      const input = c.req.valid('json')

      await setLink(scopeOf(c), input.name, { skippedCommit: input.commit })

      return c.json({ ok: true })
    },
  )

  app.post(
    '/link',
    requireAppSession,
    requireRole('ADMINISTRATOR', 'EDITOR'),
    zv('json', linkSchema),
    async (c) => {
      const input = c.req.valid('json')
      const scope = scopeOf(c)

      await using _hold = await holdSkillPackSkills(scope, [input.name])

      await dropLink(scope, input.name)
      const linked = await linkSkill(scope, input.name, input.source, c.get('userId'))

      return c.json(linked, 201)
    },
  )

  /** Forgets where the skill came from; its files stay as they are. */
  app.post(
    '/unlink',
    requireAppSession,
    requireRole('ADMINISTRATOR'),
    zv('json', nameSchema),
    async (c) => {
      const input = c.req.valid('json')
      const scope = scopeOf(c)

      await using _hold = await holdSkillPackSkills(scope, [input.name])

      await dropLink(scope, input.name)
      await db()
        .collection(SKILL_ORIGINS_COLLECTION)
        .deleteOne({ _id: skillOriginId(scope, input.name) } as never)

      return c.json({ ok: true })
    },
  )

  return app
}

startSkillLinkWatch(skillLinksEnabled)
