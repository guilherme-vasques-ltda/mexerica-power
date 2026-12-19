// Projects (MEP-500), mounted at /teams/:teamId/mexerica-projects: a team's GitHub repositories,
// one branch each, with instructions and who sees them; tasks and Bots open inside one. Announced
// on /capabilities; a server without them answers 404 and the apps keep their local folders.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { getTeamMembers } from '@/lib/identity/teams'
import { zv } from '@/lib/validate'

import { ownsProjectThread } from '../plugins/overview'
import { services } from '../plugins/runtime'

import { keepAreaOfViewers, removeProjectArea } from './area'
import { createAreaRoutes } from './area-routes'
import { keepFoldersOfViewers, removeProjectFolders } from './folders'
import { createFolderRoutes } from './folders-routes'
import { moveBot } from './conversation'
import {
  NOTE_LIMITS,
  changeNote,
  createNote,
  listNotes,
  noteSchema,
  removeProjectNotes,
} from './notes'
import { PROJECT_ID, createProjectSchema, linkBotSchema, updateProjectSchema } from './schema'
import {
  createSealed,
  deleteSealed,
  deleteSealedByKey,
  epochSchema,
  keyState,
  listSealed,
  moveEpoch,
  sealedCreateSchema,
  sealedSchema,
  updateSealed,
} from './sealed'
import {
  createProject,
  deleteProject,
  listProjects,
  readProject,
  serializeProject,
  updateProject,
} from './service'
import { mongoProjectStore } from './store'

import type { OwnsThread } from './area-refs'
import type { ProjectActor, ProjectDeps } from './service'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

/** What this server supports: an app that finds a key missing hides that part. */
export const MEXERICA_PROJECTS_CAPABILITIES = {
  projects: 1,
  botProjects: 1,
  reposForBots: 1,
} as const

type Env = { Variables: TeamAuthVariables }

const liveDeps: ProjectDeps = {
  store: mongoProjectStore,
  memberIds: async (teamId) => (await getTeamMembers(teamId)).map((member) => member.id),
  now: () => new Date(),
  keepAreaOfViewers: async (project) => {
    await keepAreaOfViewers(project)
    await keepFoldersOfViewers(project)
  },
  removeNotes: async (teamId, projectId) => {
    await removeProjectNotes(teamId, projectId)
    await removeProjectArea(teamId, projectId)
    await removeProjectFolders(teamId, projectId)
  },
}

const liveOwns: OwnsThread = (scope, connection, thread) =>
  ownsProjectThread(services, scope, connection, thread)

const actor = (c: Context<Env>): ProjectActor => ({
  teamId: c.get('teamId'),
  userId: c.get('userId'),
  role: c.get('teamRole'),
})
const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const bot = zv('param', z.object({ sessionId: z.string().min(1).max(128) }))
const note = zv(
  'param',
  z.object({ projectId: z.string().regex(PROJECT_ID), noteId: z.string().regex(PROJECT_ID) }),
)
const notesQuery = zv(
  'query',
  z
    .object({
      query: z.string().max(256).optional(),
      state: z.enum(['active', 'forgotten']).optional(),
    })
    .strict(),
)
const version = z.number().int().positive().safe()
const notePatch = zv(
  'json',
  z
    .object({ version, kind: z.enum(['note', 'decision']), text: z.string().trim().min(1) })
    .strict()
    .refine((input) => input.text.length <= NOTE_LIMITS[input.kind], 'Too long'),
)
const noteDelete = zv(
  'query',
  z
    .object({
      version: z.string().regex(/^[1-9]\d{0,8}$/),
      purge: z.enum(['true', 'false']).optional(),
    })
    .strict(),
)

const sealedQuery = zv(
  'query',
  z.object({ projectId: z.string().regex(PROJECT_ID).optional() }).strict(),
)
const sealedDrop = zv(
  'query',
  z.object({ keyId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/) }).strict(),
)
const sealedId = zv('param', z.object({ noteId: z.string().regex(PROJECT_ID) }))
const sealedPatch = sealedSchema.extend({ version })

/** What this server announces, with notes and the area only while the operator turns them on. */
export const projectCapabilities = (notes: boolean, area = false, management = false) => ({
  ...MEXERICA_PROJECTS_CAPABILITIES,
  ...(notes ? { projectNotes: 1, sealedProjectNotes: 1 } : {}),
  ...(area ? { projectsArea: 1 } : {}),
  ...(management ? { projectManagement: 1, projectFolders: 1 } : {}),
})

export function createProjectRoutes(
  deps: Partial<ProjectDeps> & {
    move?: typeof moveBot
    notes?: () => boolean
    area?: () => boolean
    management?: () => boolean
    owns?: OwnsThread
  } = {},
) {
  const live = { ...liveDeps, ...deps }
  const move = deps.move ?? moveBot
  const notesOn = deps.notes ?? (() => config.projectNotes)
  const notesOnly = async (_c: Context<Env>, next: () => Promise<void>) => {
    if (!notesOn()) throw new AppError(404, 'not_found', 'Not found')
    await next()
  }
  const areaOn = deps.area ?? (() => config.projectsArea)
  const managementOn = deps.management ?? (() => config.projectManagement)
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (
      c.get('agentRun') ||
      c.get('previewConversationOwnerUserId') ||
      c.get('cliToken')?.kind === 'agent'
    )
      throw new AppError(403, 'project_people_only', 'Projects are managed by people')
    await next()
  })
  app.use(
    '*',
    bodyLimit({
      maxSize: 64_000,
      onError: () => {
        throw new AppError(413, 'payload_too_large', 'The project is too large')
      },
    }),
  )

  app.get('/capabilities', (c) => c.json(projectCapabilities(notesOn(), areaOn(), managementOn())))
  app.get('/', async (c) => c.json({ projects: await listProjects(live, actor(c)) }))
  app.post('/', zv('json', createProjectSchema), async (c) => {
    const who = actor(c)

    return c.json(serializeProject(await createProject(live, who, c.req.valid('json')), who), 201)
  })
  app.put('/bots/:sessionId', bot, zv('json', linkBotSchema), async (c) => {
    const who = actor(c)

    await move(
      { ...who, sessionId: c.req.valid('param').sessionId, ...c.req.valid('json') },
      live.store,
    )

    return c.body(null, 204)
  })
  // "Só eu" notes, sealed on the author's devices: only the author's own, never by visibility.
  app.get('/notes/key', notesOnly, async (c) => c.json(await keyState(actor(c))))
  app.put('/notes/key', notesOnly, zv('json', epochSchema), async (c) => {
    const { from, to } = c.req.valid('json')

    return c.json(await moveEpoch(actor(c), from, to))
  })
  app.get('/notes/sealed', notesOnly, sealedQuery, async (c) =>
    c.json({ items: await listSealed(actor(c), c.req.valid('query').projectId) }),
  )
  app.delete('/notes/sealed', notesOnly, sealedDrop, async (c) =>
    c.json(await deleteSealedByKey(actor(c), c.req.valid('query').keyId)),
  )
  app.patch('/notes/sealed/:noteId', notesOnly, sealedId, zv('json', sealedPatch), async (c) => {
    const { version: at, ...input } = c.req.valid('json')

    return c.json({ item: await updateSealed(actor(c), c.req.valid('param').noteId, at, input) })
  })
  app.delete('/notes/sealed/:noteId', notesOnly, sealedId, async (c) => {
    await deleteSealed(actor(c), c.req.valid('param').noteId)

    return c.body(null, 204)
  })
  app.post(
    '/:projectId/notes/sealed',
    notesOnly,
    project,
    zv('json', sealedCreateSchema),
    async (c) =>
      c.json(
        {
          item: await createSealed(
            live.store,
            actor(c),
            c.req.valid('param').projectId,
            c.req.valid('json'),
          ),
        },
        201,
      ),
  )
  app.get('/:projectId/notes', notesOnly, project, notesQuery, async (c) => {
    const { query, state } = c.req.valid('query')

    return c.json({
      items: await listNotes(live.store, actor(c), c.req.valid('param').projectId, query, state),
    })
  })
  app.post('/:projectId/notes', notesOnly, project, zv('json', noteSchema), async (c) =>
    c.json(
      {
        item: await createNote(
          live.store,
          actor(c),
          c.req.valid('param').projectId,
          c.req.valid('json'),
        ),
      },
      201,
    ),
  )
  app.patch('/:projectId/notes/:noteId', notesOnly, note, notePatch, async (c) => {
    const { projectId, noteId } = c.req.valid('param')
    const { version: at, ...input } = c.req.valid('json')

    return c.json(await changeNote(live.store, actor(c), projectId, noteId, at, input))
  })
  app.delete('/:projectId/notes/:noteId', notesOnly, note, noteDelete, async (c) => {
    const { projectId, noteId } = c.req.valid('param')
    const { version: at, purge } = c.req.valid('query')

    return c.json(
      await changeNote(
        live.store,
        actor(c),
        projectId,
        noteId,
        Number(at),
        purge === 'true' ? 'purge' : 'forget',
      ),
    )
  })
  app.route('/', createAreaRoutes(live, areaOn, deps.owns ?? liveOwns))
  app.route('/', createFolderRoutes(live, managementOn))
  app.get('/:projectId', project, async (c) => {
    const who = actor(c)

    return c.json(
      serializeProject(await readProject(live, who, c.req.valid('param').projectId), who),
    )
  })
  app.patch('/:projectId', project, zv('json', updateProjectSchema), async (c) => {
    const who = actor(c)
    const saved = await updateProject(
      live,
      who,
      c.req.valid('param').projectId,
      c.req.valid('json'),
    )

    return c.json(serializeProject(saved, who))
  })
  app.delete('/:projectId', project, async (c) => {
    await deleteProject(live, actor(c), c.req.valid('param').projectId)

    return c.body(null, 204)
  })

  return app
}
