// Skill links, mounted at /teams/:teamId/mexerica-skill-links. On unless
// MEXERICA_SKILL_LINKS=false; announced on /capabilities, so an app asks before
// showing links and a server without them answers 404.
import { Hono } from 'hono'
import { z } from 'zod'

import { SKILL_ORIGINS_COLLECTION, skillOriginId } from '@/lib/agent/skill-store/github/origin'
import { personalSkillsScope, teamSkillsScope } from '@/lib/agent/skill-store/service'
import { config } from '@/config'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'

import { holdSkillPackSkills, storedScopeOrigins } from '../skill-packs/stored-origins'

import { linkSkill } from './link'
import { LINK_MODES, linkId, modeOf, pendingUpdate, skillLinks, teamOfScope } from './store'
import { startSkillLinkWatch } from './watch'

import type { LinkMode } from './store'
import type { NuphosTeamRole } from '@/lib/identity'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context, MiddlewareHandler } from 'hono'

type Variables = TeamAuthVariables & { requestId?: string }
type LinkContext = Context<{ Variables: Variables }>

export const skillLinksEnabled = () => config.mexericaSkillLinks.enabled

/** What this server supports, the key present only when on: an old app reads nothing. */
export const skillLinkCapabilities = (enabled: boolean) => (enabled ? { skillLinks: 1 } : {})

const name = z.string().trim().min(1).max(200)
const sha = z.string().regex(/^[0-9a-f]{40}$/)
const modeSchema = z.object({ name, mode: z.enum(LINK_MODES) })
const skipSchema = z.object({ name, commit: sha })
const nameSchema = z.object({ name })
const linkSchema = z.object({ name, source: z.string().trim().min(1).max(500) })

function isPersonal(c: LinkContext): boolean {
  const scope = c.req.query('scope')

  if (scope !== undefined && scope !== 'team' && scope !== 'personal')
    throw new AppError(400, 'invalid_input', 'scope must be team or personal')

  return scope === 'personal'
}

function scopeOf(c: LinkContext): string {
  const teamId = parseObjectId(c.get('teamId'), 'teamId').toHexString()

  return isPersonal(c)
    ? personalSkillsScope(teamId, parseObjectId(c.get('userId'), 'userId').toHexString())
    : teamSkillsScope(teamId)
}

/** The same gates as team skills: team writes are role-gated, personal skills are the member's own. */
function requireRole(...allowed: NuphosTeamRole[]): MiddlewareHandler<{ Variables: Variables }> {
  const teamGate = requireTeamRole(...allowed)

  return (c, next) => (isPersonal(c) ? next() : teamGate(c, next))
}

/** Linking and choosing how updates arrive are a person's choice in the app, never an agent's. */
const requireAppSession: MiddlewareHandler<{ Variables: Variables }> = async (c, next) => {
  if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun'))
    throw new AppError(403, 'session_required', 'Sign in to the app to manage skill links')
  await next()
}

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
  await skillLinks().updateOne(
    { _id: linkId(scope, skill) },
    { $set: fields, $setOnInsert: { scope, teamId, name: skill } },
    { upsert: true },
  )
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

      await setLink(scopeOf(c), input.name, { mode: input.mode })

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
      const linked = await linkSkill(scope, input.name, input.source, c.get('userId'))

      await skillLinks().deleteOne({ _id: linkId(scope, input.name) })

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
      await db()
        .collection(SKILL_ORIGINS_COLLECTION)
        .deleteOne({ _id: skillOriginId(scope, input.name) } as never)
      await skillLinks().deleteOne({ _id: linkId(scope, input.name) })

      return c.json({ ok: true })
    },
  )

  return app
}

startSkillLinkWatch(skillLinksEnabled)
