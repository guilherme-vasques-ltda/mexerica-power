// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import { installGithubSkills, previewGithubSkills } from '@/lib/agent/skill-store/github/install'
import { getSkillOriginDTO } from '@/lib/agent/skill-store/github/origin'
import { reviewedOrShown } from '@/lib/agent/skill-store/github/update-seen'
import { checkGithubSkillUpdates, updateGithubSkills } from '@/lib/agent/skill-store/github/updates'
import {
  deleteSkillByName,
  deleteSkillObject,
  getSkillManifest,
  getSkillMetadata,
  getSkillMutationHistory,
  getSkillObject,
  listSkillObjects,
  personalSkillsScope,
  promoteSkill,
  putSkillObject,
  teamSkillsScope,
} from '@/lib/agent/skill-store/service'
import { parseSkillUpload, skillUploadBodyLimit } from '@/lib/agent/skill-store/upload-body-limit'
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { instructionVersions } from '@/mexerica/skill-approval/restore'
import { confirmSkillEditor, isAppSession } from '@/mexerica/skill-packs/scope-gates'
import { holdLocalSkillEdit, holdSkillPackSkills } from '@/mexerica/skill-packs/stored-origins'
import { requireTeamRole } from '@/middleware/auth'

import type { NuphosTeamRole } from '@/lib/identity'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context, MiddlewareHandler } from 'hono'

type TeamSkillsVariables = TeamAuthVariables & { requestId?: string }

export const teamSkillsRoutes = new Hono<{ Variables: TeamSkillsVariables }>()

const objectKeyQuerySchema = z.object({
  key: z.string().trim().min(1),
})

const skillNameQuerySchema = z.object({
  name: z.string().trim().min(1),
})

const skillHistoryQuerySchema = skillNameQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(250).default(100),
})

const githubSourceSchema = z.object({
  source: z.string().trim().min(1).max(500),
})

const githubInstallSchema = githubSourceSchema.extend({
  commitSha: z.string().regex(/^[0-9a-f]{40}$/),
  names: z.array(z.string().trim().min(1)).min(1).max(50),
  accepted: z.array(z.string().trim().min(1)).max(50).default([]),
})

const githubUpdateSchema = z.object({
  names: z.array(z.string().trim().min(1)).min(1).max(50),
  overwriteEdited: z.array(z.string().trim().min(1)).max(50).default([]),
  /** The latest commit the member reviewed for each named skill. */
  commits: z.record(z.string(), z.string().regex(/^[0-9a-f]{40}$/)),
  reviewed: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/)).optional(),
})

type SkillsContext = Context<{ Variables: TeamSkillsVariables }>

// `?scope=personal` addresses the caller's own skills in this team; anything
// else is the team store.
function isPersonal(c: SkillsContext): boolean {
  const scope = c.req.query('scope')

  if (scope !== undefined && scope !== 'team' && scope !== 'personal') {
    throw new AppError(400, 'invalid_input', 'scope must be team or personal')
  }

  return scope === 'personal'
}

function resolveScope(c: SkillsContext): string {
  const teamId = parseObjectId(c.get('teamId'), 'teamId').toHexString()

  return isPersonal(c)
    ? personalSkillsScope(teamId, parseObjectId(c.get('userId'), 'userId').toHexString())
    : teamSkillsScope(teamId)
}

/** Team skills are role-gated; a member's own personal skills are theirs to change. */
function requireTeamSkillRole(
  ...allowed: NuphosTeamRole[]
): MiddlewareHandler<{ Variables: TeamSkillsVariables }> {
  const teamGate = requireTeamRole(...allowed)

  return (c, next) => (isPersonal(c) ? next() : teamGate(c, next))
}

function mutationContext(c: SkillsContext) {
  const requestId = c.get('requestId')

  return {
    mutationId: requestId,
    actor: {
      userId: c.get('userId'),
      source: 'desktop' as const,
      requestId,
      appSession: isAppSession(c),
    },
  }
}

teamSkillsRoutes.get('/manifest', async (c) => {
  const manifest = await getSkillManifest(resolveScope(c))

  return c.json(manifest)
})

teamSkillsRoutes.get('/objects', async (c) => {
  const listing = await listSkillObjects(resolveScope(c))

  return c.json(listing)
})

teamSkillsRoutes.get('/object', zv('query', objectKeyQuerySchema), async (c) => {
  const { key } = c.req.valid('query')
  const detail = await getSkillObject(resolveScope(c), key)

  return c.json(detail)
})

teamSkillsRoutes.get('/history', zv('query', skillHistoryQuerySchema), async (c) => {
  const { name, limit } = c.req.valid('query')
  const scope = resolveScope(c)
  const [metadata, events, origin] = await Promise.all([
    getSkillMetadata(scope, name),
    getSkillMutationHistory(scope, name, limit),
    getSkillOriginDTO(scope, name),
  ])

  const preview =
    c.req.query('versions') === '1' && c.get('teamRole') === 'ADMINISTRATOR' && isAppSession(c)
      ? await instructionVersions(scope, name)
      : undefined

  if (preview) c.header('Cache-Control', 'private, no-store')

  return c.json({ scope, name, metadata, events, origin, preview })
})

teamSkillsRoutes.post(
  '/object',
  requireTeamSkillRole('ADMINISTRATOR', 'EDITOR'),
  skillUploadBodyLimit,
  async (c) => {
    const { key: keyField, file: fileField, accepted } = parseSkillUpload(await c.req.parseBody())

    await using _skillPackHold = await holdLocalSkillEdit(resolveScope(c), { key: keyField })
    const bytes = Buffer.from(await fileField.arrayBuffer())
    const saved = await putSkillObject(
      resolveScope(c),
      keyField,
      bytes,
      fileField.type || null,
      { ...mutationContext(c), acceptsRemoteCode: isAppSession(c) ? accepted : [] },
    )

    return c.json(saved, 201)
  },
)

teamSkillsRoutes.delete(
  '/object',
  requireTeamSkillRole('ADMINISTRATOR'),
  zv('query', objectKeyQuerySchema),
  async (c) => {
    const { key } = c.req.valid('query')

    await using _skillPackHold = await holdLocalSkillEdit(resolveScope(c), { key })
    await deleteSkillObject(resolveScope(c), key, mutationContext(c))

    return c.body(null, 204)
  },
)

teamSkillsRoutes.delete(
  '/skill',
  requireTeamSkillRole('ADMINISTRATOR'),
  zv('query', skillNameQuerySchema),
  async (c) => {
    const { name } = c.req.valid('query')

    await using _skillPackHold = await holdLocalSkillEdit(resolveScope(c), { name })
    const result = await deleteSkillByName(resolveScope(c), name, mutationContext(c))

    return c.json(result)
  },
)

/** Lists the skills a public GitHub repository offers; it downloads, so it is gated like a write. */
teamSkillsRoutes.post(
  '/github/preview',
  requireTeamSkillRole('ADMINISTRATOR', 'EDITOR'),
  zv('json', githubSourceSchema),
  async (c) => {
    const { source } = c.req.valid('json')

    return c.json(await previewGithubSkills(resolveScope(c), source))
  },
)

teamSkillsRoutes.post(
  '/github/install',
  requireTeamSkillRole('ADMINISTRATOR', 'EDITOR'),
  zv('json', githubInstallSchema),
  async (c) => {
    const input = c.req.valid('json')
    const context = mutationContext(c)

    await using _skillPackHold = await holdSkillPackSkills(resolveScope(c), input.names)
    const installed = await installGithubSkills(resolveScope(c), input, {
      ...context,
      actor: { ...context.actor, source: 'import' },
      confirmAccess: () => confirmSkillEditor(c),
      acceptsRemoteCode: isAppSession(c) ? input.accepted : [],
    })

    return c.json({ installed }, 201)
  },
)

/** Compares every skill installed from GitHub with its source; downloads, so gated like a write. */
teamSkillsRoutes.post(
  '/github/updates',
  requireTeamSkillRole('ADMINISTRATOR', 'EDITOR'),
  zv('query', z.object({ review: skillNameQuerySchema.shape.name.max(200).optional() })),
  async (c) => {
    const name = c.req.valid('query').review

    if (name) c.header('Cache-Control', 'no-store')

    return c.json({
      updates: await checkGithubSkillUpdates(resolveScope(c), undefined, {
        enabled: config.mexericaSkillLinks.enabled,
        name,
        userId: c.get('userId'),
      }),
    })
  },
)

teamSkillsRoutes.post(
  '/github/update',
  requireTeamSkillRole('ADMINISTRATOR', 'EDITOR'),
  zv('json', githubUpdateSchema),
  async (c) => {
    const context = mutationContext(c)
    const input = c.req.valid('json')
    const scope = resolveScope(c)

    await using _skillPackHold = await holdSkillPackSkills(scope, input.names)
    const reviewed = await reviewedOrShown(scope, c.get('userId'), input)
    const updated = await updateGithubSkills(
      scope,
      { ...input, reviewed },
      {
        ...context,
        actor: { ...context.actor, source: 'import' },
        confirmAccess: () => confirmSkillEditor(c),
      },
    )

    return c.json({ updated })
  },
)

/** Move one of the caller's personal skills into the team store. */
teamSkillsRoutes.post(
  '/promote',
  requireTeamRole('ADMINISTRATOR', 'EDITOR'),
  zv('query', skillNameQuerySchema),
  async (c) => {
    const { name } = c.req.valid('query')
    const teamId = parseObjectId(c.get('teamId'), 'teamId').toHexString()
    const userId = parseObjectId(c.get('userId'), 'userId').toHexString()
    const objects = await promoteSkill(
      personalSkillsScope(teamId, userId),
      teamSkillsScope(teamId),
      name,
      mutationContext(c),
    )

    return c.json({ scope: teamSkillsScope(teamId), name, objects })
  },
)
