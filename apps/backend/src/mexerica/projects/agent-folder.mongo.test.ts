// The project's folder for the project's own Bot (MEP-2839), on what is stored. Fictitious data.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { createBot } from '@/lib/agent/bots'
import { agentConversations } from '@/lib/agent/db'
import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useLocalRuntimePresence } from '@/lib/test/doubles/local-runtime-presence'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'

import { prepareExecutionBoundSteer } from '../connector-provenance-steer'
import { assertFolderSeparate } from '../reserved-bots/folders'

import { projectFolderForTurn } from './agent-folder'
import { openProjectBot } from './bot'
import { createProject } from './service'
import { mongoProjectStore, projects } from './store'

import type { ProjectFolderGrant } from './agent-folder'
import type { ProjectActor, ProjectDeps } from './service'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

const id = () => new ObjectId().toHexString()
const ana = id()
const team = id()
const device = crypto.randomUUID()
const runtimeId = `local_${ana}_${device}`
const actor: ProjectActor = { teamId: team, userId: ana, role: 'EDITOR' }
const live: ProjectDeps = {
  store: mongoProjectStore,
  memberIds: async () => [ana],
  now: () => new Date(),
}
let ready = true
let running: string | undefined = 'stream'

let background = false

useAgentRunStore({
  getActiveAgentRunForSession: async () =>
    running ? ({ streamId: running, actorUserId: ana, channelIds: [] } as never) : null,
})
useLocalRuntimePresence({
  runtimePresenceStore: () =>
    ({ get: async () => ({ status: { projectBotFolder: ready } }) }) as never,
})
useSessionExecutionState({
  conversationExecutionState: async () => ({
    state: 'idle',
    asyncTasks: background ? { a: { id: 'a', state: 'running' } } : {},
  }),
})

const typed = (over: object = {}) => [
  {
    id: 'm1',
    role: 'user',
    parts: [{ type: 'text', text: 'Look' }],
    metadata: {
      version: 1,
      source: 'nuphos',
      sender: { type: 'user', id: ana, displayName: 'Ana' },
      sentAt: new Date().toISOString(),
      ...over,
    },
  },
]
const turnOf = (sessionId: string, over: object = {}) =>
  ({
    userId: ana,
    teamId: team,
    sessionId,
    signedIn: true,
    humanTurn: true,
    origin: 'user',
    run: { streamId: 'stream' },
    endpoint: { runtimeId, local: { userId: ana, deviceId: device } },
    messages: typed(),
    ...over,
  }) as unknown as PreviewChatTurnArgs

async function projectBot() {
  const project = await createProject(live, actor, {
    name: `Loja ${id()}`,
    repos: [],
    instructions: '',
    visibility: 'private',
    memberIds: [],
  })
  const { sessionId } = await openProjectBot(live, actor, project._id, 'pt-BR', {
    create: (userId, teamId, bypass, bot, session) =>
      createBot(userId, teamId, bypass, { ...bot, agentRuntime: 'claude-code' }, session),
  })

  await agentConversations().updateOne(
    { sessionId },
    {
      $set: {
        runtimeId,
        claudeCodePreviewContext: { activeTurnKey: 'turn', ownerRequestId: 'm1' },
      },
    },
  )

  return { project, sessionId }
}

const ask = (sessionId: string, over?: object): Promise<ProjectFolderGrant | undefined> =>
  projectFolderForTurn(turnOf(sessionId, over), 'turn', 0)?.() ?? Promise.resolve(undefined)
const stored = (sessionId: string) =>
  agentConversations().findOne({ sessionId }, { projection: { projectFolder: 1 } })

/** A later turn, once the word the first one got is no longer good. */
const next = (sessionId: string, fields: object = {}) =>
  agentConversations().updateOne(
    { sessionId },
    {
      $set: {
        claudeCodePreviewContext: { activeTurnKey: 'next', ...fields },
        'projectFolder.at': new Date(Date.now() - 11_000),
      },
    },
  )

async function reserved(path: string, over: object = {}) {
  const sessionId = crypto.randomUUID()
  const now = new Date()

  await agentConversations().insertOne({
    sessionId,
    teamId: team,
    userId: ana,
    reservedFromBots: true,
    createdAt: now,
    lastActiveAt: now,
    workspace: { kind: 'folder', path, runtimeId: `${runtimeId}_codex` },
    ...over,
  } as never)

  return sessionId
}

const enters = (sessionId: string, on = `${runtimeId}_codex`) =>
  assertFolderSeparate(sessionId, team, '/x/kept', on).then(
    () => 'in',
    (error: { code?: string }) => error.code,
  )

describe.skipIf(!process.env.TEST_MONGODB_URI)('the project’s folder for its own Bot', () => {
  beforeAll(connectDb)
  afterAll(closeDb)
  beforeEach(async () => {
    ready = true
    running = 'stream'
    background = false
    await agentConversations().deleteMany({ teamId: team })
    await agentDevices().deleteMany({ userId: ana })
    await agentDevices().insertOne({ userId: ana, deviceId: device, label: 'mini' } as never)
  })

  test('comes with a message its person typed, and is on record', async () => {
    const { project, sessionId } = await projectBot()
    const grant = await ask(sessionId)

    expect(grant).toMatchObject({
      userId: ana,
      teamId: team,
      sessionId,
      projectId: project._id,
      folder: `Mexerica/${project.folder}`,
      apart: [],
    })
    expect(grant!.expiresAt - Date.now()).toBeLessThanOrEqual(10_000)
    expect((await stored(sessionId))?.projectFolder).toMatchObject({ runtimeId, turnKey: 'turn' })
  })

  test('comes with nothing else, and nothing is left on record', async () => {
    const { project, sessionId } = await projectBot()
    const set = (fields: object) => agentConversations().updateOne({ sessionId }, { $set: fields })
    const no = async (over?: object) => {
      expect(await ask(sessionId, over)).toBeUndefined()
      expect((await stored(sessionId))?.projectFolder).toBeUndefined()
    }

    for (const over of [
      { signedIn: false },
      { humanTurn: false },
      { origin: 'trigger' },
      { resume: {} },
      { channelTurn: true },
      { actorUserId: id() },
      { endpoint: { runtimeId, local: { userId: id(), deviceId: device } } },
      { run: { streamId: 'another' } },
      { messages: typed({ voice: { provider: 'x', proven: true } }) },
    ])
      await no(over)
    // An app that would pass the grant on, and a computer others use.
    ready = false
    await no()
    ready = true
    await agentDevices().updateOne(
      { userId: ana },
      { $set: { access: [{ teamId: team }] as never } },
    )
    await no()
    await agentDevices().updateOne({ userId: ana }, { $unset: { access: '' } })
    // Text of another origin joined the turn, or is about to.
    await set({ 'claudeCodePreviewContext.unsignedText': true })
    await no()
    await agentConversations().updateOne(
      { sessionId },
      { $unset: { 'claudeCodePreviewContext.unsignedText': '' } },
    )
    await set({ pendingUnsignedSteers: [{ id: 's', turnKey: 'turn', state: 'pending' }] })
    await no()
    await set({ pendingUnsignedSteers: [] })
    await set({ reservedFromBots: true })
    await no()
    await agentConversations().updateOne({ sessionId }, { $unset: { reservedFromBots: '' } })
    await projects().updateOne({ _id: project._id }, { $set: { visibility: 'team' } })
    await no()
    await projects().updateOne({ _id: project._id }, { $set: { visibility: 'private' } })
    expect(await ask(sessionId)).toBeDefined()
  })

  test('names every folder inside a reserved boundary on that computer', async () => {
    const { sessionId } = await projectBot()
    const root = await reserved('/x/kept')
    const elsewhere = `local_${ana}_${crypto.randomUUID()}`

    await reserved('/x/below', { reservedFromBots: undefined, parentSessionId: root })
    await reserved('/x/unknown', { workspace: { kind: 'folder', path: '/x/unknown' } })
    await reserved('/x/away', {
      workspace: { kind: 'folder', path: '/x/away', runtimeId: elsewhere },
    })
    await reserved('/x/plain', { reservedFromBots: undefined })
    expect((await ask(sessionId))?.apart.sort()).toEqual(['/x/below', '/x/kept', '/x/unknown'])
  })

  test('of a reserved Bot and the project’s, the second to come sees the first', async () => {
    const { sessionId } = await projectBot()
    const keeper = await reserved('/x/kept')

    // The reserved one first: its folder is named, and the app keeps the project's apart from it.
    expect(await enters(keeper)).toBe('in')
    expect((await ask(sessionId))?.apart).toEqual(['/x/kept'])
    // The project's first: the reserved one waits for the turn, and for what it left running.
    expect(await enters(keeper)).toBe('reserved_bot_folder')
    expect(await enters(keeper, `local_${ana}_${crypto.randomUUID()}`)).toBe('in')
    await agentConversations().updateOne(
      { sessionId },
      { $set: { 'projectFolder.at': new Date(Date.now() - 11_000) } },
    )
    expect(await enters(keeper)).toBe('reserved_bot_folder')
    running = undefined
    await agentConversations().updateOne(
      { sessionId },
      { $unset: { 'claudeCodePreviewContext.activeTurnKey': '' } },
    )
    background = true
    expect(await enters(keeper)).toBe('reserved_bot_folder')
    background = false
    expect(await enters(keeper)).toBe('in')
    // A later message that came without the folder holds nobody back.
    running = 'stream'
    await agentConversations().updateOne(
      { sessionId },
      { $set: { 'claudeCodePreviewContext.activeTurnKey': 'next' } },
    )
    expect(await enters(keeper)).toBe('in')
  })

  describe('what a turn left running', () => {
    test('holds a reserved Bot back through a turn that came without the folder', async () => {
      const { sessionId } = await projectBot()
      const keeper = await reserved('/x/kept')

      await ask(sessionId)
      background = true
      await next(sessionId)
      expect(await enters(keeper)).toBe('reserved_bot_folder')
      background = false
      expect(await enters(keeper)).toBe('in')
    })

    test('stays on record when the next message is refused the folder', async () => {
      const { project, sessionId } = await projectBot()
      const keeper = await reserved('/x/kept')

      await ask(sessionId)
      background = true
      await next(sessionId, { ownerRequestId: 'm1' })
      await projects().updateOne({ _id: project._id }, { $set: { visibility: 'team' } })
      expect(await projectFolderForTurn(turnOf(sessionId), 'next', 0)?.()).toBeUndefined()
      expect((await stored(sessionId))?.projectFolder).toMatchObject({ runtimeId, turnKey: 'turn' })
      expect(await enters(keeper)).toBe('reserved_bot_folder')
      background = false
      expect(await enters(keeper)).toBe('in')
    })
  })

  test('a turn that has it takes only what its person types', async () => {
    const { sessionId } = await projectBot()
    const steer = (keepDirectOwnerProvenance: boolean) =>
      prepareExecutionBoundSteer({
        sessionId,
        expectedTurnKey: 'turn',
        messageId: crypto.randomUUID(),
        keepDirectOwnerProvenance,
      }).then(
        () => 'in',
        () => 'waits',
      )

    await ask(sessionId)
    expect([await steer(true), await steer(false)]).toEqual(['in', 'waits'])
    // And one that took something else first is not given the folder.
    await agentConversations().updateOne({ sessionId }, { $unset: { projectFolder: '' } })
    expect(await steer(false)).toBe('in')
    expect(await ask(sessionId)).toBeUndefined()
  })
})
