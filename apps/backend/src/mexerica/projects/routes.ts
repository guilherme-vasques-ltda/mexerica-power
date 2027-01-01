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

import { registerSelection, wikiCapabilities } from './selection'
import { linearEnabled } from '../linear/availability'
import { ownsProjectThread } from '../plugins/overview'
import { services } from '../plugins/runtime'

import { createConfirmationFollowRoutes } from '../workflows/confirmation/follow-routes'
import { createIssueRoutes } from '../project-issues/routes'
import { createWorkflowRoutes } from '../workflows/routes'

import { createAreaRoutes } from './area-routes'
import { projectCapabilities } from './capabilities'
import { projectDataDeps } from './cleanup'
import { createDriveFolderRoutes } from './drive-folder-routes'
import { createFolderRoutes } from './folders-routes'
import { createVaultRoutes } from './vault/routes'
import { createWikiRoutes } from './wiki/routes'
import { moveBot } from './conversation'
import { projectCrudRoutes } from './crud-routes'
import { createDecisionRoutes } from './decision-routes'
import { deliverableCorrectionsOn, deliverableShortcutsOn } from './deliverables/availability'
import { noteDelete, notePatch, notesQuery, version } from './note-route-input'
import { changeNote, createNote, listNotes, noteSchema } from './notes'
import { ruleReceiptRoutes } from './rule-receipt-routes'
import { PROJECT_ID, linkBotSchema } from './schema'
import { createSelectedProject, selectedProjectSchema } from './selected-project'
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
import { readProject, serializeProject } from './service'
import { mongoProjectStore } from './store'

import type { LinearDeps } from '../linear/connections'
import type { OwnsThread } from './area-refs'
import type { ProjectActor, ProjectDeps } from './service'
import type { TeamAuthVariables } from './route-env'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const liveDeps: ProjectDeps = {
  store: mongoProjectStore,
  memberIds: async (teamId) => (await getTeamMembers(teamId)).map((member) => member.id),
  now: () => new Date(),
  ...projectDataDeps,
}

const liveOwns: OwnsThread = (scope, connection, thread) =>
  ownsProjectThread(services, scope, connection, thread)

const actor = (c: Context<Env>): ProjectActor => ({
  teamId: c.get('teamId'),
  userId: c.get('userId'),
  role: c.get('teamRole'),
  signedIn: Boolean(c.get('sessionId')) && !c.get('cliToken'),
})
const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const bot = zv('param', z.object({ sessionId: z.string().min(1).max(128) }))
const note = zv(
  'param',
  z.object({ projectId: z.string().regex(PROJECT_ID), noteId: z.string().regex(PROJECT_ID) }),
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

export function createProjectRoutes(
  deps: Partial<ProjectDeps> & {
    move?: typeof moveBot
    notes?: () => boolean
    area?: () => boolean
    management?: () => boolean
    deliverables?: () => boolean
    deliverableComments?: () => boolean
    workflows?: () => boolean
    drive?: () => boolean
    wiki?: () => boolean
    vault?: () => boolean
    owns?: OwnsThread
    linear?: LinearDeps
    issues?: () => boolean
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
  const deliverablesOn = deps.deliverables ?? (() => config.mexericaProjectDeliverables)
  const commentsOn = deps.deliverableComments ?? (() => config.mexericaDeliverableComments)
  const driveOn = deps.drive ?? (() => config.mexericaBotStorage.shared)
  const wikiOn = deps.wiki ?? (() => config.projectWiki)
  const vaultOn = deps.vault ?? (() => config.projectVault)
  const workflowsOn = deps.workflows ?? (() => config.mexericaWorkflows)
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
  registerSelection(app)
  const limit = (maxSize: number) =>
    bodyLimit({
      maxSize,
      onError: () => {
        throw new AppError(413, 'payload_too_large', 'The project is too large')
      },
    })
  const projectLimit = limit(64_000)
  // Eight excerpts of 4,000 characters, in a script that takes three bytes for each.
  const selectionLimit = limit(256_000)

  app.use('*', (c, next) =>
    (c.req.path.endsWith('/from-selection') ? selectionLimit : projectLimit)(c, next),
  )

  app.get('/capabilities', (c) =>
    c.json({
      ...wikiCapabilities(notesOn(), actor(c).role, driveOn()),
      ...(notesOn() && areaOn() && config.projectDecisionWrites && actor(c).role !== 'VIEWER'
        ? { projectFromSelection: 1 }
        : {}),
      ...projectCapabilities(
        notesOn(),
        areaOn(),
        managementOn(),
        deliverablesOn(),
        commentsOn(),
        workflowsOn(),
        driveOn(),
        config.mexericaDeliverableApprovals,
        config.projectDecisionWrites,
        (deps.issues ?? linearEnabled)(),
        wikiOn(),
      ),
      ...(vaultOn() ? { projectVault: 1 } : {}),
      ...(deliverablesOn() && deliverableShortcutsOn(actor(c).teamId)
        ? { deliverableShortcuts: 1 }
        : {}),
      ...(deliverablesOn() && deliverableCorrectionsOn(actor(c).teamId)
        ? { deliverableCorrections: 1 }
        : {}),
    }),
  )
  app.post('/from-selection', zv('json', selectedProjectSchema), async (c) => {
    if (
      !notesOn() ||
      !areaOn() ||
      !config.projectDecisionWrites ||
      !c.get('sessionId') ||
      c.get('cliToken')
    )
      throw new AppError(404, 'not_found', 'Not found')
    const who = actor(c)
    const project = await createSelectedProject(live, who, c.req.valid('json'))

    return c.json(serializeProject(project, who), 201)
  })
  app.route('/:projectId/rule-receipt', ruleReceiptRoutes(live.store, actor, areaOn))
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
  app.route(
    '/',
    createDecisionRoutes(notesOn, () => notesOn() && config.projectDecisionWrites),
  )
  app.route('/', createAreaRoutes(live, areaOn, deps.owns ?? liveOwns))
  app.route('/', createFolderRoutes(live, managementOn))
  app.route('/', createVaultRoutes(live, vaultOn))
  app.route('/', createDriveFolderRoutes(actor, driveOn))
  app.route('/', createIssueRoutes(live, deps.linear))
  app.route('/', createWorkflowRoutes(live, workflowsOn))
  app.route('/', createConfirmationFollowRoutes(live.now, workflowsOn))
  app.route('/', createWikiRoutes({ enabled: wikiOn }))
  app.route('/', projectCrudRoutes(live, actor))

  return app
}
