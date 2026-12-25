// A project deleted halfway (MEP-1974): whichever step fails, asking again or the sweep finishes it, and
// what was said stays. Fictitious data in an isolated database.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { createBot } from '@/lib/agent/bots'
import { agentConversations, agentMessages, upsertConversationShell } from '@/lib/agent/db'
import { restoreArchivedConversation } from '@/lib/agent/db/archive'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { entries } from '../notebooks/store'

import { projectGroups } from './area'
import { openProjectBot } from './bot'
import { projectWorkOf } from './bot-marker'
import { projectDataDeps } from './cleanup'
import { moveBot } from './conversation'
import { mongoProjectDeletions, projectDeletions, sweepProjectDeletions } from './deletion'
import { deliverables } from './deliverables/store'
import { projectFolders } from './folders'
import { noteTarget } from './notes'
import { createProject, deleteProject } from './service'
import { mongoProjectStore, projects } from './store'

import type { ProjectActor, ProjectDeps } from './service'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()
const as = (userId: string, role: ProjectActor['role'] = 'EDITOR'): ProjectActor => ({
  teamId: team,
  userId,
  role,
})
const later = () => new Date(Date.now() + 10 * 60_000)
const live: ProjectDeps = {
  store: mongoProjectStore,
  memberIds: async () => [ana, bia],
  now: () => new Date(),
  ...projectDataDeps,
}
const make: typeof createBot = (userId, teamId, bypass, bot, sessionId) =>
  createBot(userId, teamId, bypass, { ...bot, agentRuntime: 'claude-code' }, sessionId)
const code = (run: Promise<unknown>) =>
  run.then(
    () => 'ok',
    (error: unknown) => (error instanceof AppError ? error.code : (error as Error).message),
  )
const cut = async () => {
  throw new Error('cut short')
}
const row = (sessionId: string) => agentConversations().findOne({ sessionId })

/** A project with its Bot, work under it, one message, and something kept in each place. */
async function full() {
  const project = await createProject(live, as(ana), {
    name: 'Loja Aurora',
    repos: [],
    instructions: '',
    visibility: 'private',
    memberIds: [],
  })
  const { sessionId: bot } = await openProjectBot(live, as(ana), project._id, 'pt-BR', {
    create: make,
  })
  const work = crypto.randomUUID()

  await upsertConversationShell({
    sessionId: work,
    userId: ana,
    teamId: team,
    title: 'Trabalho',
    firstMessage: 'faça',
    source: 'agent.thread',
    agentRuntime: 'claude-code',
    parentSessionId: bot,
    ...projectWorkOf((await row(bot))!),
  })
  await agentMessages().insertOne({
    sessionId: bot,
    userId: ana,
    messageId: crypto.randomUUID(),
    index: 0,
    role: 'user',
    parts: [{ type: 'text', text: 'guarde isto' }],
    createdAt: new Date(),
  } as never)
  const at = { teamId: team, projectId: project._id }

  await entries().insertOne({
    teamId: team,
    target: noteTarget(project._id),
    hashes: [crypto.randomUUID()],
  } as never)
  await projectGroups().insertOne({ ...at, _id: crypto.randomUUID(), userId: ana } as never)
  await projectFolders().insertOne({ ...at, _id: crypto.randomUUID(), userId: ana } as never)
  await deliverables().insertOne({ ...at, _id: crypto.randomUUID() } as never)

  return { projectId: project._id, bot, work }
}

/** What is left of a project, besides its conversations. */
async function left(projectId: string) {
  const at = { teamId: team, projectId }
  const [project, notes, groups, folders, results, deletion] = await Promise.all([
    projects().countDocuments({ _id: projectId }),
    entries().countDocuments({ teamId: team, target: noteTarget(projectId) }),
    projectGroups().countDocuments(at),
    projectFolders().countDocuments(at),
    deliverables().countDocuments(at),
    projectDeletions().countDocuments({ _id: projectId }),
  ])

  return { project, notes, groups, folders, results, deletion }
}

const NOTHING = { project: 0, notes: 0, groups: 0, folders: 0, results: 0, deletion: 0 }

async function allGone({ projectId, bot, work }: Awaited<ReturnType<typeof full>>) {
  expect(await left(projectId)).toEqual(NOTHING)
  for (const sessionId of [bot, work]) {
    const kept = await row(sessionId)

    expect(kept?.archivedAt).toBeInstanceOf(Date)
    expect(kept?.projectBotOf).toBeUndefined()
  }
  expect(await agentMessages().countDocuments({ sessionId: bot })).toBe(1)
}

const removed = (after: () => Promise<never>): Partial<ProjectDeps> => ({
  store: {
    ...mongoProjectStore,
    remove: async (teamId, projectId) => {
      await projects().deleteOne({ _id: projectId, teamId })

      return after()
    },
  },
})
/** Every place the work may stop, once the project itself is gone. */
const STOPS: Record<string, Partial<ProjectDeps>> = {
  'before its deliverables go': removed(cut),
  'before its Bot is let go': { releaseBot: cut },
  'with its Bot let go and not archived': {
    releaseBot: async (teamId, projectId) => {
      await agentConversations().updateOne({ teamId, projectBotOf: projectId }, [
        { $set: { projectBotId: '$sessionId', projectBotFrom: '$projectBotOf' } },
        { $unset: 'projectBotOf' },
      ])
      await cut()
    },
  },
  'with its Bot archived and its work not': {
    releaseBot: async (teamId, projectId) => {
      await agentConversations().updateOne({ teamId, projectBotOf: projectId }, [
        {
          $set: {
            projectBotId: '$sessionId',
            projectBotFrom: '$projectBotOf',
            archivedAt: new Date(),
          },
        },
        { $unset: 'projectBotOf' },
      ])
      await cut()
    },
  },
  'before the Bot is noted as archived': {
    deletions: { ...mongoProjectDeletions, botReleased: cut },
  },
  'before its notes go': { removeNotes: cut },
  'before it is struck off': { deletions: { ...mongoProjectDeletions, end: cut } },
}

describe.skipIf(!mongoEnabled)('a project deleted halfway (MEP-1974)', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().createIndex({ sessionId: 1 }, { unique: true })
  }, 60_000)
  beforeEach(() => projectDeletions().deleteMany({}))
  afterAll(async () => {
    for (const kept of [projects(), entries(), projectGroups(), projectFolders(), deliverables()])
      await kept.deleteMany({ teamId: team } as never)
    await projectDeletions().deleteMany({ teamId: team })
    await agentConversations().deleteMany({ teamId: team })
    await agentMessages().deleteMany({ userId: ana })
    await closeDb()
  })

  test('with nothing in the way it all goes at once, and the conversations stay', async () => {
    const project = await full()

    await deleteProject(live, as(ana), project.projectId)
    await allGone(project)
    expect(await code(deleteProject(live, as(ana), project.projectId))).toBe('project_not_found')
  })

  for (const [stop, broken] of Object.entries(STOPS)) {
    test(`stopped ${stop}, asking again finishes it`, async () => {
      const project = await full()

      // Gone from the person's list already, it is not an error to them.
      expect(await code(deleteProject({ ...live, ...broken }, as(ana), project.projectId))).toBe(
        'ok',
      )
      expect((await left(project.projectId)).deletion).toBe(1)
      expect(await code(deleteProject(live, as(bia), project.projectId))).toBe('project_not_found')
      await deleteProject(live, as(ana), project.projectId)
      await allGone(project)
    })

    test(`stopped ${stop}, the sweep finishes it, as often as it runs`, async () => {
      const project = await full()

      await deleteProject({ ...live, ...broken }, as(ana), project.projectId)
      await sweepProjectDeletions({ ...projectDataDeps, ...(broken.removeNotes ? broken : {}) })
      expect((await left(project.projectId)).deletion).toBe(1)
      await Promise.all([
        sweepProjectDeletions(projectDataDeps, later()),
        sweepProjectDeletions(projectDataDeps, later()),
      ])
      await sweepProjectDeletions(projectDataDeps, later())
      await allGone(project)
    })
  }

  test('a project that could not be removed stays whole, and no sweep removes it', async () => {
    const project = await full()
    const before = await left(project.projectId)
    const broken = { ...live, store: { ...mongoProjectStore, remove: cut } }

    expect(await code(deleteProject(broken, as(ana), project.projectId))).toBe('cut short')
    await sweepProjectDeletions(projectDataDeps, later())
    expect(await left(project.projectId)).toEqual(before)
    expect((await row(project.bot))?.projectBotOf).toBe(project.projectId)
    expect((await row(project.bot))?.archivedAt).toBeUndefined()
    await deleteProject(live, as(ana), project.projectId)
    await allGone(project)
  })

  test('nothing starts when what was asked cannot be written down', async () => {
    const project = await full()
    const broken = { ...live, deletions: { ...mongoProjectDeletions, begin: cut } }

    expect(await code(deleteProject(broken, as(ana), project.projectId))).toBe('cut short')
    expect(await left(project.projectId)).toMatchObject({ project: 1, notes: 1, results: 1 })
    expect((await row(project.bot))?.archivedAt).toBeUndefined()
  })

  test('a Bot its person brought back meanwhile is not archived again', async () => {
    const project = await full()

    await deleteProject({ ...live, removeNotes: cut }, as(ana), project.projectId)
    await restoreArchivedConversation(project.bot, { source: 'user', userId: ana })
    await sweepProjectDeletions(projectDataDeps, later())
    expect(await left(project.projectId)).toEqual(NOTHING)
    expect((await row(project.bot))?.archivedAt).toBeUndefined()
  })

  test('a Bot moved to another project is not archived when that one is deleted', async () => {
    const { projectId, bot } = await full()

    await deleteProject(live, as(ana), projectId)
    await restoreArchivedConversation(bot, { source: 'user', userId: ana })
    const other = await createProject(live, as(bia), {
      name: 'Da equipe',
      repos: [],
      instructions: '',
      visibility: 'team',
      memberIds: [],
    })

    await moveBot({ teamId: team, userId: ana, sessionId: bot, projectId: other._id })
    expect((await row(bot))?.mexericaProjectId).toBe(other._id)
    await deleteProject(live, as(bia, 'ADMINISTRATOR'), other._id)
    await sweepProjectDeletions(projectDataDeps, later())
    expect(await left(other._id)).toEqual(NOTHING)
    expect((await row(bot))?.archivedAt).toBeUndefined()
  })

  test('one deletion that keeps failing does not hold the others', async () => {
    const [stuck, fine] = [await full(), await full()]

    for (const one of [stuck, fine])
      await deleteProject({ ...live, releaseBot: cut }, as(ana), one.projectId)
    await sweepProjectDeletions(
      {
        ...projectDataDeps,
        releaseBot: async (teamId, projectId, userId) =>
          projectId === stuck.projectId
            ? cut()
            : projectDataDeps.releaseBot(teamId, projectId, userId),
      },
      later(),
    )
    await allGone(fine)
    expect((await left(stuck.projectId)).deletion).toBe(1)
    await sweepProjectDeletions(projectDataDeps, later())
    await allGone(stuck)
  })
})
