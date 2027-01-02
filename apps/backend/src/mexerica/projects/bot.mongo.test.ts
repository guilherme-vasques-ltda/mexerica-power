import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { createBot } from '@/lib/agent/bots'
import { archiveIdleConversations } from '@/lib/agent/conversation-auto-archive'
import { agentConversations, agentMessages, getConversations } from '@/lib/agent/db'
import { conversationAccess } from '@/lib/agent/db/access'
import { setConversationArchived } from '@/lib/agent/db/archive'
import { addChannelAgent, setBotPublic } from '@/lib/agent/db/bot-membership'
import { upsertConversationShell } from '@/lib/agent/db/conversations'
import { setConversationAvatar, setConversationParent } from '@/lib/agent/db/maintenance'
import { getConversationTranscriptForAgent } from '@/lib/agent/db/transcript-read'
import { availableTo } from '@/lib/agent/memory-native/store/availability'
import { authorizeThreadDelivery } from '@/lib/agent/thread-bridge'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { BERGA_SOURCE } from '../berga/marker'
import { isBotTopicRoot } from '../bot-topics/root'
import { observerMayReach, sameBoundary } from '../reserved-bots/boundary'
import { reservedMemoryGate } from '../reserved-bots/memory'

import { openProjectBot, releaseProjectBot, renameProjectBot } from './bot'
import { projectWorkOf } from './bot-marker'
import { hiddenProjectBots } from './bot-wall'
import { moveBot } from './conversation'
import { githubScopeOf, inGithubScope } from './github-scope'
import { projectBlock } from './prompt'
import { createProject, deleteProject, updateProject } from './service'
import { mongoProjectStore, projects } from './store'

import type { ProjectDoc } from './schema'
import type { ProjectActor, ProjectDeps } from './service'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const teamOid = new ObjectId()
const team = teamOid.toHexString()
const ana = new ObjectId().toHexString()
const bia = new ObjectId().toHexString()

const as = (userId: string, role: ProjectActor['role'] = 'EDITOR'): ProjectActor => ({
  teamId: team,
  userId,
  role,
})
const live: ProjectDeps = {
  store: mongoProjectStore,
  memberIds: async () => [ana, bia],
  now: () => new Date(),
  renameBot: renameProjectBot,
  releaseBot: releaseProjectBot,
}

// The real maker of Bots, on a computer chosen here instead of one read from the runtime catalog.
const made = mock((...args: Parameters<typeof createBot>) => {
  const [userId, teamId, bypass, bot, sessionId] = args

  return createBot(userId, teamId, bypass, { ...bot, agentRuntime: 'claude-code' }, sessionId)
})
const botsOf = (project: ProjectDoc) =>
  agentConversations().countDocuments({ projectBotOf: project._id })

/** The id a project's Bot had when it was worked out from the team and the project. */
function guessable(project: ProjectDoc) {
  const hex = sha256Hex(`project-bot:${team}:${project._id}`)

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `5${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-')
}
const open = (project: ProjectDoc, who = as(ana)) =>
  openProjectBot(live, who, project._id, 'pt-BR', { create: made })

const newProject = (over: Partial<Parameters<typeof createProject>[2]> = {}, who = as(ana)) =>
  createProject(live, who, {
    name: 'Loja Aurora',
    repos: [],
    instructions: '',
    visibility: 'private',
    memberIds: [],
    ...over,
  })

const row = (sessionId: string) => agentConversations().findOne({ sessionId })
const code = (run: Promise<unknown>) =>
  run.then(
    () => 'ok',
    (error: unknown) => (error instanceof AppError ? error.code : String(error)),
  )

async function say(sessionId: string, text: string) {
  await agentMessages().insertOne({
    sessionId,
    userId: ana,
    messageId: randomUUID(),
    index: 0,
    role: 'user',
    parts: [{ type: 'text', text }],
    createdAt: new Date(),
  } as never)
  await agentConversations().updateOne({ sessionId }, { $set: { messageCount: 1 } })
}

/** A Trabalho as the Bot's own tool makes it, without starting an agent. */
async function work(parent: string) {
  const source = await row(parent)
  const sessionId = randomUUID()

  await upsertConversationShell({
    sessionId,
    userId: ana,
    teamId: team,
    title: 'Trabalho',
    firstMessage: 'faça',
    source: 'agent.thread',
    agentRuntime: 'claude-code',
    parentSessionId: parent,
    parentGrants: source!,
    ...projectWorkOf(source!),
  })

  return sessionId
}

async function plain({
  sessionId = randomUUID(),
  ...over
}: Record<string, unknown> & { sessionId?: string } = {}) {
  await agentConversations().insertOne({
    sessionId,
    userId: ana,
    teamId: team,
    title: 'Conversa',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...over,
  } as never)

  return sessionId
}

const listed = async (options: Partial<Parameters<typeof getConversations>[1]> = {}) =>
  (await getConversations(ana, { teamId: team, limit: 100, ...options })).conversations.map(
    (item) => item.sessionId,
  )

const lines = async (reader: string | undefined, sessionId: string) =>
  (
    await getConversationTranscriptForAgent(ana, {
      teamId: team,
      sessionId,
      ...(reader === undefined ? {} : { requestingSessionId: reader }),
    })
  )?.lines.join('\n')

describe.skipIf(!mongoEnabled)('a project opens on its own Bot (MEP-1974)', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().createIndex({ sessionId: 1 }, { unique: true })
    await teams().insertOne({
      _id: teamOid,
      name: 'Equipe de teste',
      ownerID: new ObjectId(ana),
      createdAt: new Date(),
      updatedAt: new Date(),
      members: [ana, bia].map((id) => ({
        userId: new ObjectId(id),
        role: 'EDITOR',
        joinedAt: new Date(),
      })),
    } as never)
  })

  afterAll(async () => {
    await projects().deleteMany({ teamId: team })
    await agentConversations().deleteMany({ teamId: team })
    await agentMessages().deleteMany({ userId: ana })
    await teams().deleteOne({ _id: teamOid })
    await closeDb()
  })

  test('two projects have one Bot each, and opening again finds the same one', async () => {
    const [aurora, bosque] = [await newProject(), await newProject({ name: 'Bosque' })]
    const [first, second] = [await open(aurora), await open(bosque)]

    expect(first.sessionId).not.toBe(second.sessionId)
    expect(first.name).toBe('Loja Aurora')
    expect(await open(aurora)).toEqual(first)
    expect(await row(first.sessionId)).toMatchObject({
      userId: ana,
      projectBotOf: aurora._id,
      mexericaProjectId: aurora._id,
      avatar: expect.any(String),
    })
    for (const project of [aurora, bosque])
      expect(await agentConversations().countDocuments({ projectBotOf: project._id })).toBe(1)
  })

  test('opening at the same time from several screens makes one Bot', async () => {
    const project = await newProject({ name: 'Ao mesmo tempo' })
    const opened = await Promise.all(Array.from({ length: 12 }, () => open(project)))

    expect(new Set(opened.map((bot) => bot.sessionId)).size).toBe(1)
    expect(await agentConversations().countDocuments({ mexericaProjectId: project._id })).toBe(1)
  })

  test('nobody can take the Bot’s place by working out its id', async () => {
    const project = await newProject({ name: 'Id adivinhado' })
    const taken = await plain({ sessionId: guessable(project), userId: bia })
    const { sessionId } = await open(project)

    expect(sessionId).not.toBe(taken)
    expect((await open(project)).sessionId).toBe(sessionId)
    expect(conversationAccess((await row(sessionId))!, bia)).toBeNull()
    expect((await row(taken))?.projectBotOf).toBeUndefined()
  })

  test('the database refuses a second Bot for the same project', async () => {
    const project = await newProject({ name: 'Um só' })

    await open(project)
    await expect(plain({ projectBotOf: project._id })).rejects.toMatchObject({ code: 11000 })
    expect(await botsOf(project)).toBe(1)
  })

  test('a Bot made under the older id is still the one that opens, is renamed and let go', async () => {
    const project = await newProject({ name: 'Com Bot antigo' })
    const old = await plain({
      sessionId: guessable(project),
      title: project.name,
      avatar: '05-rembrandt',
      agentRuntime: 'claude-code',
      projectBotOf: project._id,
      mexericaProjectId: project._id,
    })

    await say(old, 'já estava aqui')
    expect((await open(project)).sessionId).toBe(old)
    expect(await botsOf(project)).toBe(1)
    await updateProject(live, as(ana), project._id, { expectedRevision: 1, name: 'Renomeado' })
    expect((await open(project)).name).toBe('Renomeado')
    await deleteProject(live, as(ana), project._id)
    expect(await row(old)).toMatchObject({ projectBotId: old, archivedAt: expect.any(Date) })
    expect(await agentMessages().countDocuments({ sessionId: old })).toBe(1)
  })

  test('a project from before opens on its Bot, with nothing in it changed', async () => {
    const old = await newProject({
      name: 'De antes',
      repos: [
        { fullName: 'acme/site', branch: 'main' },
        { fullName: 'acme/Api', branch: 'develop' },
        { fullName: 'acme/legado', branch: 'main', useWithBots: false },
      ],
    })
    const task = await plain({ mexericaProjectId: old._id })
    const ordinaryBot = await plain({ mexericaProjectId: old._id, avatar: '05-rembrandt' })
    const { sessionId } = await open(old)

    expect(await projects().findOne({ _id: old._id })).toEqual(old)
    expect(sessionId).not.toBe(ordinaryBot)
    expect((await row(task))?.mexericaProjectId).toBe(old._id)
    expect((await row(ordinaryBot))?.projectBotOf).toBeUndefined()
  })

  test('only the person who made the project opens it', async () => {
    const shared = await newProject({ name: 'Da equipe', visibility: 'team' })
    const hidden = await newProject({ name: 'Só da Ana' })

    expect(await code(open(shared, as(bia, 'ADMINISTRATOR')))).toBe('project_bot_owner_only')
    expect(await code(open(hidden, as(bia, 'ADMINISTRATOR')))).toBe('project_not_found')
    const bot = await row((await open(hidden)).sessionId)

    expect(conversationAccess(bot!, bia)).toBeNull()
    expect(conversationAccess(bot!, ana)).toBe('owner')
  })

  test('a project others see gets no Bot, not even for who made it', async () => {
    for (const visibility of ['team', 'members'] as const) {
      const project = await newProject({
        name: `Vista por outros: ${visibility}`,
        visibility,
        ...(visibility === 'members' ? { memberIds: [bia] } : {}),
      })

      expect(await code(open(project))).toBe('project_bot_private_only')
      expect(await botsOf(project)).toBe(0)
    }
  })

  test('a project shared and then private again opens on the same Bot, with its history', async () => {
    const project = await newProject({ name: 'Vai e volta' })
    const { sessionId } = await open(project)

    await say(sessionId, 'lembre disto')
    const change = async (expectedRevision: number, visibility: 'team' | 'private') =>
      (await updateProject(live, as(ana), project._id, { expectedRevision, visibility })).revision
    const shared = await change(1, 'team')

    expect(await code(open(project))).toBe('project_bot_private_only')
    expect(conversationAccess((await row(sessionId))!, bia)).toBeNull()
    expect((await row(sessionId))?.archivedAt).toBeUndefined()
    await change(shared, 'private')
    expect((await open(project)).sessionId).toBe(sessionId)
    expect(await agentMessages().countDocuments({ sessionId })).toBe(1)
  })

  test('with no AI in the team nothing is made, and it says what is missing', async () => {
    const project = await newProject({ name: 'Sem IA' })
    const failing = openProjectBot(live, as(ana), project._id, undefined, {
      create: () =>
        Promise.reject(new AppError(409, 'claude_code_setup_required', 'Set up an agent')),
    })

    expect(await code(failing)).toBe('project_bot_runtime_required')
    expect(await botsOf(project)).toBe(0)
  })

  test('it is in no list of Bots or tasks, and its questions still reach the Inbox', async () => {
    const project = await newProject({ name: 'Fora da lista' })
    const { sessionId } = await open(project)

    expect(await listed()).not.toContain(sessionId)
    expect(await listed({ bots: true })).not.toContain(sessionId)
    await agentConversations().updateOne(
      { sessionId },
      {
        $set: {
          inputRequests: [
            { id: 'q1', status: 'open', category: 'approval', question: 'Posso?', revision: 1 },
          ],
        } as never,
      },
    )
    expect(await listed({ pendingDecision: true })).toContain(sessionId)
  })

  test('nothing moves, shares, converts or archives it while the project exists', async () => {
    const [project, other] = [await newProject({ name: 'Fixo' }), await newProject({ name: 'B' })]
    const { sessionId } = await open(project)
    const before = await row(sessionId)
    const bystander = await plain()
    const channel = await plain({ kind: 'channel' })
    const move = (projectId: string | null) =>
      moveBot({ teamId: team, userId: ana, sessionId, projectId })

    expect(await code(move(null))).toBe('project_bot_protected')
    expect(await code(move(other._id))).toBe('project_bot_protected')
    expect(await code(setConversationAvatar(sessionId, null, ana))).toBe('project_bot_protected')
    expect(await code(setConversationArchived(sessionId, true, { source: 'user' }))).toBe(
      'project_bot_protected',
    )
    expect(await code(addChannelAgent(channel, sessionId, ana))).toBe('project_bot_protected')
    expect(await code(setConversationParent(sessionId, ana, team, bystander))).toBe(
      'project_bot_protected',
    )
    expect(await code(setConversationParent(bystander, ana, team, sessionId))).toBe(
      'project_bot_protected',
    )
    expect(await code(setBotPublic(sessionId, ana, team, true))).not.toBe('ok')
    await agentConversations().updateOne({ sessionId }, { $set: { lastActiveAt: new Date(0) } })
    await archiveIdleConversations(new Date(), 7)
    const { lastActiveAt: _was, ...kept } = before!

    expect(await row(sessionId)).toMatchObject(kept)
    expect((await row(sessionId))?.archivedAt).toBeUndefined()
  })

  test('an ordinary Bot moved in, out or away leaves the link as it was', async () => {
    const project = await newProject({ name: 'Com visita' })
    const { sessionId } = await open(project)
    const visitor = await plain({ avatar: '05-rembrandt' })
    const move = (projectId: string | null) =>
      moveBot({ teamId: team, userId: ana, sessionId: visitor, projectId })

    await move(project._id)
    expect((await open(project)).sessionId).toBe(sessionId)
    await setConversationArchived(visitor, true, { source: 'user', userId: ana })
    expect((await open(project)).sessionId).toBe(sessionId)
    await move(null)
    expect((await row(sessionId))?.mexericaProjectId).toBe(project._id)
  })

  test('what is said in one project does not reach the other', async () => {
    const [aurora, bosque] = [
      await newProject({ name: 'Aurora' }),
      await newProject({ name: 'Bosque 2' }),
    ]
    const [a, b] = [(await open(aurora)).sessionId, (await open(bosque)).sessionId]
    const [workA, workB] = [await work(a), await work(b)]
    const outsider = await plain({ avatar: '05-rembrandt' })

    await say(a, 'segredo da Aurora')
    await say(workB, 'plano do Bosque')
    expect(await lines(undefined, a)).toContain('segredo da Aurora')
    expect(await lines(a, a)).toContain('segredo da Aurora')
    expect(await lines(workA, a)).toContain('segredo da Aurora')
    for (const reader of [b, workB, outsider, '']) expect(await lines(reader, a)).toBeUndefined()
    // The Bot of one project reaches neither the other's work nor a conversation in no project.
    for (const target of [b, workB, outsider]) {
      expect(await observerMayReach(a, target)).toBe(false)
      expect(await sameBoundary(a, target)).toBe(false)
      expect(await code(send(a, target))).not.toBe('ok')
    }
    expect(await code(send(outsider, a))).not.toBe('ok')
    expect(await code(send(a, workA))).toBe('ok')
    expect(await code(send(workA, a))).toBe('ok')
    expect(await listed({ reservedFrom: a })).toEqual([workA])
    expect(await hiddenProjectBots([team], a)).not.toContain(a)
    expect(await hiddenProjectBots([team], a)).toContain(b)
    expect(await hiddenProjectBots([team], outsider)).toEqual(expect.arrayContaining([a, b]))
  })

  test('no other Agent reads or messages what its Bot opened, and Berga only reads it', async () => {
    const project = await newProject({ name: 'Padaria' })
    const { sessionId: bot } = await open(project)
    const child = await work(bot)
    const grandchild = await work(child)
    const inside = [child, grandchild]
    const outsider = await plain({ avatar: '05-rembrandt' })
    const outside = [outsider, await work(outsider)]
    const berga = await plain({ metadata: { source: BERGA_SOURCE } })
    // Only placed in the project by its person: still a conversation like any other.
    const placed = await plain({ mexericaProjectId: project._id })

    for (const target of inside) {
      await say(target, 'receita da Padaria')
      for (const reader of [...outside, '']) {
        expect(await lines(reader, target)).toBeUndefined()
        expect(await observerMayReach(reader, target)).toBe(false)
        expect(await sameBoundary(reader, target)).toBe(false)
      }
      for (const sender of [...outside, berga])
        expect(await code(send(sender, target))).not.toBe('ok')
      for (const reader of [undefined, bot, berga])
        expect(await lines(reader, target)).toContain('receita da Padaria')
      expect(await sameBoundary(berga, target)).toBe(false)
      expect(await sameBoundary(berga, target, { reading: true })).toBe(true)
      expect(await code(send(bot, target))).toBe('ok')
    }
    for (const reader of outside) {
      expect(await listed({ reservedFrom: reader })).not.toEqual(expect.arrayContaining([child]))
      expect(await hiddenProjectBots([team], reader)).toEqual(
        expect.arrayContaining([bot, ...inside]),
      )
      expect(await observerMayReach(reader, placed)).toBe(true)
    }
    for (const seen of [await listed(), await listed({ reservedFrom: berga })])
      expect(seen).toEqual(expect.arrayContaining(inside))
    const hiddenFromBerga = await hiddenProjectBots([team], berga)

    expect(hiddenFromBerga).toContain(bot)
    for (const id of inside) expect(hiddenFromBerga).not.toContain(id)
    // With the project gone, its Bot is one Berga may give work to again, and nobody else's.
    await deleteProject(live, as(ana), project._id)
    expect(await sameBoundary(berga, bot)).toBe(true)
    expect(await sameBoundary(outsider, bot)).toBe(false)
    expect(await sameBoundary(berga, child)).toBe(false)
  })

  test('a Trabalho is born in the project, at any depth, and says so to the agent', async () => {
    const project = await newProject({ name: 'Obra', instructions: 'Responda em português.' })
    const { sessionId } = await open(project)
    const child = await work(sessionId)
    const grandchild = await work(child)

    for (const id of [child, grandchild]) {
      expect(await row(id)).toMatchObject({
        mexericaProjectId: project._id,
        projectBotId: sessionId,
      })
      expect(await projectBlock(await row(id))).toContain('Responda em português.')
    }
    expect(await listed()).toEqual(expect.arrayContaining([child, grandchild]))
    expect(projectWorkOf((await row(await plain({ mexericaProjectId: project._id })))!)).toEqual({})
  })

  test('each Bot and its work reach the repositories of their own project only', async () => {
    const site = await newProject({
      name: 'Site',
      repos: [
        { fullName: 'acme/Site', branch: 'main' },
        { fullName: 'acme/api', branch: 'develop' },
        { fullName: 'acme/legado', branch: 'main', useWithBots: false },
      ],
    })
    const loja = await newProject({
      name: 'Loja',
      repos: [{ fullName: 'acme/loja', branch: 'main' }],
    })
    const empty = await newProject({ name: 'Sem repositório' })
    const [s, l, none] = [
      (await open(site)).sessionId,
      (await open(loja)).sessionId,
      (await open(empty)).sessionId,
    ]

    for (const id of [s, await work(s), await work(await work(s))]) {
      const scope = await githubScopeOf(id)

      expect(new Set(scope!.repositories)).toEqual(new Set(['acme/api', 'acme/site']))
      expect(inGithubScope(scope, 'acme/loja')).toBe(false)
      expect(inGithubScope(scope, 'acme/legado')).toBe(false)
    }
    expect([...(await githubScopeOf(await work(l)))!.repositories]).toEqual(['acme/loja'])
    const nothing = await githubScopeOf(await work(none))

    expect(nothing?.repositories.size).toBe(0)
    expect(inGithubScope(nothing, 'acme/site')).toBe(false)
    expect(await projectBlock(await row(none))).toContain('It has no repositories yet.')
    // A repository linked later is there at once; the Bot is the same.
    await updateProject(live, as(ana), empty._id, {
      expectedRevision: 1,
      repos: [{ fullName: 'acme/novo', branch: 'main' }],
    })
    expect([...(await githubScopeOf(none))!.repositories]).toEqual(['acme/novo'])
  })

  test('only rules in force reach the Bot and its work, and an app that does not know them keeps them', async () => {
    const project = await newProject({ name: 'Com regras' })
    const { sessionId } = await open(project)
    const child = await work(sessionId)
    const rules = [
      { id: randomUUID(), text: 'Rode os testes antes de propor.', active: true },
      { id: randomUUID(), text: 'Regra ainda em rascunho.', active: false },
    ]
    const saved = await updateProject(live, as(ana), project._id, { expectedRevision: 1, rules })

    for (const id of [sessionId, child]) {
      const block = await projectBlock(await row(id))

      expect(block).toContain('- Rode os testes antes de propor.')
      expect(block).not.toContain('rascunho')
    }
    const renamed = await updateProject(live, as(ana), project._id, {
      expectedRevision: saved.revision,
      name: 'Outro nome',
    })

    expect(renamed.rules).toEqual(saved.rules)
    // Shared with the team, the project keeps its rules but no conversation follows them.
    const shared = await updateProject(live, as(ana), project._id, {
      expectedRevision: renamed.revision,
      visibility: 'team',
    })

    expect(shared.rules).toEqual(saved.rules)
    expect(await projectBlock(await row(child))).not.toContain('Rode os testes')
    const { revision } = await updateProject(live, as(ana), project._id, {
      expectedRevision: shared.revision,
      visibility: 'private',
    })

    expect(await projectBlock(await row(child))).toContain('- Rode os testes antes de propor.')
    expect(
      await code(
        updateProject(live, as(bia), project._id, {
          expectedRevision: revision,
          rules: [],
        }),
      ),
    ).toBe('project_not_found')
  })

  test('it starts with no connection of the person, and GitHub is the project’s', async () => {
    const { sessionId } = await open(await newProject({ name: 'Sem conexões' }))
    const { credentialAccess } = (await row(sessionId))!
    const { updatedAt: _at, updatedBy: _by, ...access } = credentialAccess!

    expect(access.githubInstallationIds).toBeUndefined()
    expect(Object.values(access).flat().filter(Boolean)).toEqual([])
  })

  test('the person’s own memories stay out, and what it keeps stays with it', async () => {
    const { sessionId } = await open(await newProject({ name: 'Memória' }))
    const child = await work(sessionId)
    const ordinary = await plain({ avatar: '05-rembrandt' })
    const personal = { scope: 'personal' as const, text: 'x', title: 'x' }

    for (const id of [sessionId, child]) {
      expect(
        await reservedMemoryGate({ userId: ana, conversationId: id, input: personal }),
      ).toEqual({ restrictedToSessionId: id })
      expect(JSON.stringify(await availableTo(ana, team, id))).toContain(
        JSON.stringify({ $or: [{ scope: 'team' }, { restrictedToSessionId: id }] }),
      )
    }
    expect(
      await reservedMemoryGate({ userId: ana, conversationId: ordinary, input: personal }),
    ).toEqual({})
    expect(JSON.stringify(await availableTo(ana, team, ordinary))).not.toContain('restrictedTo')
  })

  test('a team memory it saves reaches the team’s other Bots', async () => {
    const { sessionId } = await open(await newProject({ name: 'Memória da equipe' }))
    const ordinary = await plain({ avatar: '05-rembrandt' })
    const shared = { scope: 'team' as const, text: 'x', title: 'x' }

    expect(
      await reservedMemoryGate({ userId: ana, conversationId: sessionId, input: shared }),
    ).toEqual({})
    expect(await hiddenProjectBots([team], ordinary)).toContain(sessionId)
    expect(JSON.stringify(await availableTo(ana, team, ordinary))).not.toContain(sessionId)
  })

  test('its side work is the project’s, so it opens no loose topic', async () => {
    const { sessionId } = await open(await newProject({ name: 'Sem assunto solto' }))

    expect(isBotTopicRoot(await row(sessionId), { userId: ana, teamId: team })).toBe(false)
  })

  test('its name follows the project until the person gives it one', async () => {
    const project = await newProject({ name: 'Antigo' })
    const { sessionId } = await open(project)
    const renamed = await updateProject(live, as(ana), project._id, {
      expectedRevision: 1,
      name: 'Novo',
    })

    expect((await row(sessionId))?.title).toBe('Novo')
    await agentConversations().updateOne({ sessionId }, { $set: { title: 'Tina' } })
    await updateProject(live, as(ana), project._id, {
      expectedRevision: renamed.revision,
      name: 'Outro',
    })
    expect((await open(project)).name).toBe('Tina')
  })

  test('a deleted project leaves its Bot archived with what was said, reaching no repository', async () => {
    const project = await newProject({
      name: 'Vai embora',
      repos: [{ fullName: 'acme/site', branch: 'main' }],
    })
    const { sessionId } = await open(project)

    await say(sessionId, 'guarde isto')
    await deleteProject(live, as(ana), project._id)
    const bot = await row(sessionId)

    expect(bot?.archivedAt).toBeInstanceOf(Date)
    expect(bot?.projectBotOf).toBeUndefined()
    expect(await lines(undefined, sessionId)).toContain('guarde isto')
    expect((await githubScopeOf(sessionId))?.repositories.size).toBe(0)
    expect(await code(open(project))).toBe('project_not_found')
    expect(await listed({ archived: 'only' })).toContain(sessionId)
  })
})

const send = (sessionId: string, targetSessionId: string) =>
  authorizeThreadDelivery({ userId: ana, teamId: team, sessionId, targetSessionId } as never)
