// Skill pack routes, mounted at /teams/:teamId/mexerica-skill-packs and off
// unless MEXERICA_SKILL_PACKS is set. The flag is announced on /capabilities: an
// app asks before showing packs, and a server without them answers 404.
import { createHash } from 'node:crypto'

import { Hono } from 'hono'
import { z } from 'zod'

import { personalSkillsScope, teamSkillsScope } from '@/lib/agent/skill-store/service'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'

import { skillPacksEnabled } from './flag'
import { checkSkillPackUpdates, removeSkillPack, updateSkillPack } from './pack-updates'
import { defaultSkillPackDeps, installSkillPack, listSkillPacks, previewSkillPack } from './packs'

import type { SkillPackDeps } from './packs'
import type { NuphosTeamRole } from '@/lib/identity'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context, MiddlewareHandler } from 'hono'

type Variables = TeamAuthVariables & { requestId?: string }
type PackContext = Context<{ Variables: Variables }>

/** What this server supports, the key present only when on: an old app reads nothing. */
export const skillPackCapabilities = (enabled: boolean) => (enabled ? { skillPacks: 1 } : {})

const sha = z.string().regex(/^[0-9a-f]{40}$/)
const names = z.array(z.string().trim().min(1).max(100)).min(1).max(50)
const reviewId = z.string().min(1).max(100)
const installSchema = z.object({ commitSha: sha, names, reviewId })
const updateSchema = z.object({
  names,
  overwriteEdited: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
  /** The latest commit the person reviewed for each named skill. */
  commits: z.record(sha),
  /** The update list the person reviewed. */
  reviewId,
})
const removeSchema = z.object({ names: names.optional() })

function isPersonal(c: PackContext): boolean {
  const scope = c.req.query('scope')

  if (scope !== undefined && scope !== 'team' && scope !== 'personal')
    throw new AppError(400, 'invalid_input', 'scope must be team or personal')

  return scope === 'personal'
}

function scopeOf(c: PackContext): string {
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

/**
 * The client may send its request id, so a replay key also names who did what,
 * where, and with which request body: a reused id never stands for other content.
 */
/**
 * Installing, updating and removing are a person's choice in the app: a CLI token
 * or an agent run is refused, as for connections and Bot permissions.
 */
const requireAppSession: MiddlewareHandler<{ Variables: Variables }> = async (c, next) => {
  if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun'))
    throw new AppError(403, 'session_required', 'Sign in to the app to manage skill packs')
  await next()
}

function mutationContext(c: PackContext, operation: string, input: unknown) {
  const requestId = c.get('requestId')
  const body = createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 32)

  return {
    mutationId:
      requestId &&
      `mexerica-skill-pack:${operation}:${scopeOf(c)}:${c.get('userId')}:${c.req.param('id')}:${body}:${requestId}`,
    actor: { userId: c.get('userId'), source: 'import' as const, requestId },
  }
}

export function createSkillPackRoutes(
  enabled: () => boolean = skillPacksEnabled,
  deps: SkillPackDeps = defaultSkillPackDeps,
) {
  const app = new Hono<{ Variables: Variables }>()

  app.get('/capabilities', (c) => c.json(skillPackCapabilities(enabled())))

  app.use('*', async (c, next) => {
    if (!enabled())
      throw new AppError(404, 'mexerica_skill_packs_disabled', 'This server does not support this')
    await next()
  })

  app.get('/', async (c) => {
    // Deleting team skills is for administrators, as on the Skills page.
    const canRemove = isPersonal(c) || c.get('teamRole') === 'ADMINISTRATOR'
    const packs = await listSkillPacks(scopeOf(c), deps)

    return c.json({ packs: packs.map((pack) => ({ ...pack, canRemove })) })
  })

  /** Downloads the pack at its latest commit; gated like a write, as GitHub previews are. */
  app.post('/:id/preview', requireAppSession, requireRole('ADMINISTRATOR', 'EDITOR'), async (c) =>
    c.json(await previewSkillPack(scopeOf(c), c.req.param('id'), c.get('userId'), deps)),
  )

  app.post(
    '/:id/install',
    requireAppSession,
    requireRole('ADMINISTRATOR', 'EDITOR'),
    zv('json', installSchema),
    async (c) => {
      const installed = await installSkillPack(
        scopeOf(c),
        c.req.param('id'),
        c.req.valid('json'),
        mutationContext(c, 'install', c.req.valid('json')),
        deps,
      )

      return c.json({ installed }, 201)
    },
  )

  app.post('/:id/updates', requireAppSession, requireRole('ADMINISTRATOR', 'EDITOR'), async (c) =>
    c.json(await checkSkillPackUpdates(scopeOf(c), c.req.param('id'), c.get('userId'), deps)),
  )

  app.post(
    '/:id/update',
    requireAppSession,
    requireRole('ADMINISTRATOR', 'EDITOR'),
    zv('json', updateSchema),
    async (c) => {
      const updated = await updateSkillPack(
        scopeOf(c),
        c.req.param('id'),
        c.req.valid('json'),
        mutationContext(c, 'update', c.req.valid('json')),
        deps,
      )

      return c.json({ updated })
    },
  )

  /** Deleting team skills is for administrators, as on the Skills page. */
  app.post(
    '/:id/remove',
    requireAppSession,
    requireRole('ADMINISTRATOR'),
    zv('json', removeSchema),
    async (c) =>
      c.json(
        await removeSkillPack(
          scopeOf(c),
          c.req.param('id'),
          c.req.valid('json'),
          mutationContext(c, 'remove', c.req.valid('json')),
          deps,
        ),
      ),
  )

  return app
}
