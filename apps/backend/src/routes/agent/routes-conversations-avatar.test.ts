// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { MEXERIQUINHA_DEFAULTS } from '@/lib/agent/mexeriquinhas'
import { derivedUpstreamAvatar } from '@/lib/agent/bot-avatars'
import { hostedAvatarOwner } from '@/lib/identity/avatar-url'
import { options } from '@/lib/test/credential-options-fixture'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { useEnabledEngine } from '@/mexerica/engine/test-enabled'

import { agent } from './router'

useReservedBoundary(noReservedBots)

useEnabledEngine()

let optionsLoad = () => Promise.resolve(options)

useCredentialOptions({ getAgentCredentialOptions: () => optionsLoad() })

// A Bot made without a runtime goes on its owner's default one.
useConversationChatRoute({
  resolveNewConversationRuntime: async () => ({ agentRuntime: 'claude-code' }),
})

const turns: { text: string; avatar?: string }[] = []

useConversationTurn({
  startConversationTurn: (_data, target, text) => {
    turns.push({ text, avatar: target.avatar })

    return Promise.resolve({ status: 'started' as const, run: Promise.resolve(undefined) })
  },
})

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const otherTeam = 'cccccccccccccccccccccccc'
const caller = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const botId = 'dddddddddddddddddddddddd'

let owner = caller
let managerIds: string[] = []
let saved: (string | null)[] = []
// The background each saved face was stored with; undefined leaves it as it was.
let backgrounds: (string | undefined)[] = []
// Who each saved face is recorded as changed by.
let actors: string[] = []
let stillThere = true
let shells: Record<string, unknown>[] = []
let currentAvatar: string | undefined
let concurrentAvatar: string | undefined
let member = true
let claimWins = true
let parentSessionId: string | undefined
// What the token is besides its person: an agent run or a CLI token.
let signedInAs: Record<string, unknown> = {}

useIdentity({
  authenticateToken: async (token: string) => ({
    user: { id: caller },
    ...signedInAs,
    ...(token === 'run-token' ? { agentRun: true } : {}),
  }),
  getTeamMembership: async () => (member ? { role: 'MEMBER' } : null),
})
useAgentDb({
  getReadableConversation: async (_session, _user, team) =>
    team === teamId
      ? {
          _id: new ObjectId(botId),
          sessionId: 's1',
          userId: owner,
          teamId,
          participantIds: managerIds,
          managerIds,
          ...(currentAvatar ? { avatar: currentAvatar } : {}),
          ...(parentSessionId ? { parentSessionId } : {}),
        }
      : null,
  upsertConversationShell: async (data) => {
    shells.push(data)

    return { isNew: true }
  },
  claimBotAvatar: async (_session, avatar, actorId) => {
    if (!claimWins) {
      currentAvatar = '07-ada'

      return false
    }
    saved.push(avatar)
    actors.push(actorId)

    return true
  },
  // As the write: a face changes only on a Bot; taking it away works on any.
  setConversationAvatar: async (_session, avatar, actorId, background, expectedAvatar) => {
    if (concurrentAvatar) currentAvatar = concurrentAvatar
    if (expectedAvatar !== undefined && currentAvatar !== expectedAvatar) return false
    if (!stillThere || (avatar !== null && !currentAvatar)) return false
    saved.push(avatar)
    backgrounds.push(background)
    actors.push(actorId)

    return true
  },
})
// Full-access grants a new Bot starts with: \`${userId}:${conversationId}\` → bypass.
const bypass = new Map<string, unknown>()
let left: string[] = []
// The Bots whose stored photos were pruned.
let pruned: string[] = []

useDb({
  db: () => ({
    collection: () => ({
      updateOne: (
        filter: { conversationId: string; userId: string },
        update: { $setOnInsert?: { bypass?: unknown } },
      ) => {
        bypass.set(`${filter.userId}:${filter.conversationId}`, update.$setOnInsert?.bypass)

        return Promise.resolve()
      },
      // The chats a Bot made a Task leaves.
      find: (filter: { agentSessionIds?: string }) => {
        if (filter.agentSessionIds) left.push(filter.agentSessionIds)

        return { toArray: () => Promise.resolve([]) }
      },
      updateMany: () => Promise.resolve(),
      // An uploaded face: nothing else is stored for this Bot, and nothing to prune.
      // A new Bot also has no parent to take its permission mode from.
      findOne: () => Promise.resolve(null),
      deleteMany: (filter: { userId: unknown }) => {
        pruned.push(String(filter.userId))

        return Promise.resolve()
      },
    }),
  }),
})
const app = new Hono().route('/agent', agent)

app.onError((error, c) =>
  c.json({ error: error.message }, (error as { status?: 400 | 404 }).status ?? 500),
)
beforeEach(() => {
  left = []
  pruned = []
  owner = caller
  managerIds = []
  saved = []
  backgrounds = []
  actors = []
  stillThere = true
  shells = []
  currentAvatar = undefined
  concurrentAvatar = undefined
  member = true
  claimWins = true
  parentSessionId = undefined
  signedInAs = {}
  turns.length = 0
})
const pick = (avatar: unknown, team = teamId, background?: unknown) =>
  app.request(`/agent/conversations/s1/avatar?teamId=${team}`, {
    method: 'PATCH',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify(background === undefined ? { avatar } : { avatar, background }),
  })

test("the owner changes a Bot's face, and taking it away makes it a Task", async () => {
  currentAvatar = '07-ada'
  const response = await pick('05-rembrandt')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ avatar: '05-rembrandt' })
  // A photo it wore before is not kept.
  expect(pruned).toEqual([botId])
  expect(left).toEqual([])
  expect((await pick(null)).status).toBe(200)
  expect(saved).toEqual(['05-rembrandt', null])
  expect(actors).toEqual([caller, caller])
  // A Task is never in a chat.
  expect(left).toEqual(['s1'])
})

test('only the owner picks; a participant may not', async () => {
  owner = 'someone-else'
  expect((await pick('07-ada')).status).toBe(404)
  managerIds = [caller]
  expect((await pick('07-ada')).status).toBe(404)
  expect(saved).toEqual([])
})

test('a Mexeriquinha role, the base one and an upstream name are all faces', async () => {
  currentAvatar = '07-ada'
  for (const avatar of ['codaba', 'base', '07-ada']) {
    const response = await pick(avatar)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ avatar })
  }
  expect(saved).toEqual(['codaba', 'base', '07-ada'])
})

test('advertises support for role avatars', async () => {
  const response = await app.request('/agent/bots/capabilities', {
    headers: { authorization: 'Bearer test-token' },
  })

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    roleAvatars: true,
    visualOnlyAvatar: true,
    reservedBots: 1,
    mexericaEngine: 1,
    mexericaEnginePlatforms: ['darwin', 'linux', 'win32'],
    mexericaEngineProfileSwitch: 1,
    mexericaEngineModelList: 1,
    mexericaResponsesAttachments: 1,
    mexericaVideoAttachments: 1,
    channelReplyFailures: true,
    equivalentFallbackModels: 1,
    autoCompaction: 1,
    usageSpike: 1,
    teamDefaultModel: 2,
    modelCatalog: 1,
    botResourceMonitor: 1,
    turnUndo: 2,
    catastropheGuard: 1,
    instructionReview: 1,
    botInterview: 1,
    instructionCompare: 1,
    automationDraft: 1,
    instructionVersions: 1,
    instructionVersionDelete: 1,
    publicBots: 1,
    ownRequest: 1,
  })
})

test('public Bots are announced only while the server has them on', async () => {
  const previous = config.mexericaPublicBots.enabled
  const get = async () =>
    (await (
      await app.request('/agent/bots/capabilities', {
        headers: { authorization: 'Bearer test-token' },
      })
    ).json()) as Record<string, unknown>

  try {
    config.mexericaPublicBots.enabled = false
    expect(await get()).not.toHaveProperty('publicBots')
    config.mexericaPublicBots.enabled = true
    expect(await get()).toHaveProperty('publicBots', 1)
  } finally {
    config.mexericaPublicBots.enabled = previous
  }
})

test('the copy of chats is offered only to apps that know its second version', async () => {
  const previous = config.mexericaKeptChats
  const get = async () =>
    (await (
      await app.request('/agent/bots/capabilities', {
        headers: { authorization: 'Bearer test-token' },
      })
    ).json()) as Record<string, unknown>

  try {
    config.mexericaKeptChats = false
    expect(await get()).not.toHaveProperty('keptChats')
    config.mexericaKeptChats = true
    expect(await get()).toHaveProperty('keptChats', 2)
  } finally {
    config.mexericaKeptChats = previous
  }
})

test('the automatic summary offer is additive and absent when switched off', async () => {
  const previous = config.mexericaIdleWarmCompaction
  const get = () =>
    app.request('/agent/bots/capabilities', { headers: { authorization: 'Bearer test-token' } })

  try {
    config.mexericaIdleWarmCompaction = true
    const { autoCompaction, ...olderAppFields } = (await (await get()).json()) as Record<
      string,
      unknown
    >

    expect(autoCompaction).toBe(1)
    config.mexericaIdleWarmCompaction = false
    expect(await (await get()).json()).toEqual(olderAppFields)
  } finally {
    config.mexericaIdleWarmCompaction = previous
  }
})

test('the local monitor offer is additive for previous apps and absent when switched off', async () => {
  const previous = config.mexericaBotResourceMonitor
  const get = () =>
    app.request('/agent/bots/capabilities', { headers: { authorization: 'Bearer test-token' } })

  try {
    config.mexericaBotResourceMonitor = true
    const { botResourceMonitor, ...olderAppFields } = (await (await get()).json()) as Record<
      string,
      unknown
    >

    expect(botResourceMonitor).toBe(1)
    config.mexericaBotResourceMonitor = false
    expect(await (await get()).json()).toEqual(olderAppFields)
  } finally {
    config.mexericaBotResourceMonitor = previous
  }
})

test('a legacy editor echo preserves the stored role; a face without a tint is a choice', async () => {
  currentAvatar = 'codaba'
  const fallback = derivedUpstreamAvatar('s1')
  const response = await pick(fallback, teamId, 'none')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ avatar: 'codaba', background: 'none' })
  expect(saved).toEqual([])
  expect(pruned).toEqual([])
  expect((await pick(fallback, teamId, 'sky')).status).toBe(200)
  expect(saved).toEqual(['codaba'])
  expect(backgrounds).toEqual(['sky'])
  expect(pruned).toEqual([])
  expect(fallback).not.toBe('07-ada')
  expect((await pick('07-ada')).status).toBe(200)
  expect(saved).toEqual(['codaba', '07-ada'])
  expect((await pick(fallback)).status).toBe(200)
  expect(saved.at(-1)).toBe(fallback)
})

test('a legacy tint edit keeps a role chosen after the old editor opened', async () => {
  const oldFace = '07-ada'

  expect(oldFace).not.toBe(derivedUpstreamAvatar('s1'))
  currentAvatar = 'codaba'
  const response = await pick(oldFace, teamId, 'sky')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ avatar: 'codaba', background: 'sky' })
  expect(saved).toEqual(['codaba'])
  expect(backgrounds).toEqual(['sky'])
  expect(pruned).toEqual([])
})

test('a legacy tint edit cannot replace a role chosen between the server read and write', async () => {
  currentAvatar = '07-ada'
  concurrentAvatar = 'codaba'
  const response = await pick(currentAvatar, teamId, 'sky')

  expect(response.status).toBe(409)
  expect(currentAvatar).toBe('codaba')
  expect(saved).toEqual([])
  expect(backgrounds).toEqual([])
  expect(pruned).toEqual([])
})

test('the legacy echo cannot bypass ownership or replace a concurrent face pick', async () => {
  const fallback = derivedUpstreamAvatar('s1')

  currentAvatar = 'codaba'
  owner = 'someone-else'
  expect((await pick(fallback, teamId, 'none')).status).toBe(404)
  owner = caller
  concurrentAvatar = '07-ada'
  expect((await pick(fallback, teamId, 'sky')).status).toBe(409)
  expect(saved).toEqual([])
  expect(pruned).toEqual([])
})

test('a face named like an upstream one is still taken, as upstream took it', async () => {
  currentAvatar = '07-ada'
  const response = await pick('99-custom')

  expect(response.status).toBe(200)
  expect(saved).toEqual(['99-custom'])
})

test('rejects anything that is not a catalog name', async () => {
  currentAvatar = '07-ada'
  for (const avatar of [
    '../etc/passwd',
    'rembrandt',
    '05-Rembrandt.svg',
    5,
    '',
    'nao-existe',
    'Codaba',
  ])
    expect((await pick(avatar)).status).toBe(400)
  expect(saved).toEqual([])
})

test('a background is saved with the face, and leaving it out keeps the one there is', async () => {
  currentAvatar = '07-ada'
  const response = await pick('05-rembrandt', teamId, 'sky')

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ avatar: '05-rembrandt', background: 'sky' })
  expect((await pick('05-rembrandt', teamId, 'none')).status).toBe(200)
  expect((await pick('07-ada')).status).toBe(200)
  expect(backgrounds).toEqual(['sky', 'none', undefined])
})

test('rejects a background that is not a tint name', async () => {
  currentAvatar = '07-ada'
  for (const background of ['teal', 'Sky', '#D6E6F7', '', null, 3])
    expect((await pick('05-rembrandt', teamId, background)).status).toBe(400)
  expect(saved).toEqual([])
})

test('another team cannot see the conversation', async () => {
  expect((await pick('07-ada', otherTeam)).status).toBe(404)
  expect(saved).toEqual([])
})

test('an Agent deleted between the check and the write is not found', async () => {
  currentAvatar = '07-ada'
  stillThere = false
  expect((await pick('05-rembrandt')).status).toBe(404)
})

test('a face never makes a Task a Bot', async () => {
  parentSessionId = 'lead'
  const response = await pick('07-ada')

  expect(response.status).toBe(400)
  expect(await response.json()).toEqual({ error: 'Only a Bot has a face to change' })
  expect(saved).toEqual([])
})

// A 1x1 PNG.
const photo = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
)
const upload = (body: Uint8Array) =>
  app.request(`/agent/conversations/s1/avatar/image?teamId=${teamId}`, {
    method: 'PUT',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/octet-stream' },
    body,
  })

test("the owner uploads a photo as a Bot's face", async () => {
  currentAvatar = '07-ada'
  const response = await upload(photo)
  const { avatar } = (await response.json()) as { avatar: string }

  expect(response.status).toBe(200)
  expect(hostedAvatarOwner(avatar)).toBe(botId)
  expect(saved).toEqual([avatar])
  expect(actors).toEqual([caller])
})

test('a photo is only for a Bot, from its owner, and must be an image', async () => {
  expect((await upload(photo)).status).toBe(400)
  currentAvatar = '07-ada'
  expect((await upload(Buffer.from('not an image'))).status).toBe(415)
  owner = 'someone-else'
  expect((await upload(photo)).status).toBe(404)
  expect(saved).toEqual([])
})

const createBot = (body: Record<string, unknown> = {}, team = teamId) =>
  app.request(`/agent/bots?teamId=${team}`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

test('"+" on Bots creates a Bot with a name and its derived face, before any message', async () => {
  const response = await createBot()
  const body = (await response.json()) as { sessionId: string; title: string; avatar: string }

  expect(response.status).toBe(201)
  // A Bot works on its own: it starts in full access.
  expect(bypass.get(`${caller}:${body.sessionId}`)).toBe(true)
  expect(body.title).toBe('New Bot')
  expect(MEXERIQUINHA_DEFAULTS).toContain(body.avatar)
  expect(shells).toEqual([
    {
      sessionId: body.sessionId,
      userId: caller,
      teamId,
      title: 'New Bot',
      firstMessage: '',
      // All, as a new chat starts.
      credentialAccess: expect.objectContaining({ allCredentials: true, allDevices: true }),
      bot: {
        // Private: a client that never asks for public makes no public Bot (#5683).
        avatar: body.avatar,
        change: {
          kind: 'bot_changed',
          at: expect.any(Date),
          actorId: caller,
          via: 'new_bot',
          avatar: body.avatar,
        },
      },
      // On its owner's default agent, so every list shows its runtime from the start.
      agentRuntime: 'claude-code',
    },
  ])
})

test.each([
  ['an agent run', { agentRun: true }],
  ['an agent token', { cliToken: { id: 'k1', kind: 'agent', name: 'Deploy' } }],
])('%s creates a Bot without Full Access, which stays its person’s', async (_who, as) => {
  signedInAs = as
  const response = await createBot()
  const { sessionId } = (await response.json()) as { sessionId: string }

  expect(response.status).toBe(201)
  expect(bypass.get(`${caller}:${sessionId}`)).toBe(false)
})

test('a personal token creates a Bot in Full Access, as its person does', async () => {
  signedInAs = { cliToken: { id: 'k2', kind: 'personal', name: 'Laptop' } }
  const response = await createBot()
  const { sessionId } = (await response.json()) as { sessionId: string }

  expect(response.status).toBe(201)
  expect(bypass.get(`${caller}:${sessionId}`)).toBe(true)
})

test('"+" on Bots still makes the Bot when its owner\'s options cannot be read', async () => {
  optionsLoad = () => Promise.reject(new Error('down'))
  try {
    const response = await createBot()

    expect(response.status).toBe(201)
    // Nothing stored: the Bot asks its owner to choose.
    expect(shells[0]).not.toHaveProperty('credentialAccess')
  } finally {
    optionsLoad = () => Promise.resolve(options)
  }
})

test('"+" on Bots may start a Bot on a picked background', async () => {
  const response = await createBot({ avatar: '07-ada', background: 'peach' })

  expect(response.status).toBe(201)
  expect(await response.json()).toMatchObject({ avatar: '07-ada', avatarBackground: 'peach' })
  expect(shells[0]?.bot).toMatchObject({ avatar: '07-ada', background: 'peach' })
  // None is no background at all.
  expect((await createBot({ background: 'none' })).status).toBe(201)
  expect(shells[1]?.bot).not.toHaveProperty('background')
  expect((await createBot({ background: 'teal' })).status).toBe(400)
  expect(shells).toHaveLength(2)
})

test('"+" on Bots may start a Bot with a Mexeriquinha role, or an upstream face', async () => {
  for (const avatar of ['codaba', 'base', '07-ada']) {
    const response = await createBot({ avatar })

    expect(response.status).toBe(201)
    expect(await response.json()).toMatchObject({ avatar })
  }
  expect((await createBot({ avatar: 'nao-existe' })).status).toBe(400)
  expect(shells).toHaveLength(3)
})

const makeBot = () =>
  app.request(`/agent/conversations/s1/bot?teamId=${teamId}`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-token' },
  })

test('"Make this a Bot" gives the Task its face and asks it to name itself', async () => {
  const response = await makeBot()
  const { avatar } = (await response.json()) as { avatar: string }

  expect(response.status).toBe(200)
  expect(MEXERIQUINHA_DEFAULTS).toContain(avatar)
  expect(saved).toEqual([avatar])
  expect(actors).toEqual([caller])
  expect(turns).toHaveLength(1)
  expect(turns[0]?.avatar).toBe(avatar)
  expect(turns[0]?.text).toContain('update_self')
})

test('"Make this a Bot" leaves a Bot as it is, and only the owner may', async () => {
  currentAvatar = '07-ada'
  expect(await (await makeBot()).json()).toEqual({ avatar: '07-ada' })
  currentAvatar = undefined
  owner = 'someone-else'
  expect((await makeBot()).status).toBe(404)
  expect(saved).toEqual([])
  expect(turns).toEqual([])
})

test('"Make this a Bot" refuses a sub-task', async () => {
  parentSessionId = 'parent'
  expect((await makeBot()).status).toBe(400)
  expect(saved).toEqual([])
  expect(turns).toEqual([])
})

test('"+" on Bots places the Bot on the runtime a new chat would use', async () => {
  const response = await createBot({
    runtimeId: 'rt_local-1',
    agentRuntime: 'claude-code',
    runtimeLabel: 'This Mac',
  })

  expect(response.status).toBe(201)
  expect(shells[0]).toMatchObject({
    agentRuntime: 'claude-code',
    runtimeId: 'rt_local-1',
    runtimeLabel: 'This Mac',
  })
})

test('"+" on Bots rejects a runtime that is not one', async () => {
  expect((await createBot({ agentRuntime: 'not-a-runtime' })).status).toBe(400)
  expect((await createBot({ runtimeId: '../x' })).status).toBe(400)
  expect(shells).toEqual([])
})

test('"+" on Bots needs membership in the team', async () => {
  member = false
  expect((await createBot()).status).toBe(403)
  expect(shells).toEqual([])
})

test('"Make this a Bot" clicked twice at once starts one turn', async () => {
  claimWins = false

  expect(await (await makeBot()).json()).toEqual({ avatar: '07-ada' })
  expect(saved).toEqual([])
  expect(turns).toEqual([])
})

test('a visual-only mascot changes neither the name nor the discovery instructions', async () => {
  const draft = { title: 'Aurora', onboarding: true, avatar: 'pomarca' }

  expect((await createBot(draft)).status).toBe(201)
  expect((await createBot({ ...draft, visualOnlyAvatar: true })).status).toBe(201)
  expect(shells[0]?.bot).not.toHaveProperty('visualOnlyAvatar')
  expect(shells[1]?.bot).toMatchObject({ avatar: 'pomarca', visualOnlyAvatar: true })
  expect(shells[1]?.title).toBe(draft.title)
  expect(shells[1]?.instructions).toBe(shells[0]?.instructions)
  expect((await createBot({ ...draft, visualOnlyAvatar: 'true' })).status).toBe(400)
})

test('coordination starter keeps its role outside the editable mission', async () => {
  const response = await createBot({
    title: 'Coordinator',
    starter: 'coordinate',
    onboarding: true,
  })

  expect(response.status).toBe(201)
  expect(shells[0]?.botStarter).toBe('coordinate')
  expect(shells[0]?.instructions).toBeUndefined()
  expect(shells[0]?.botOnboarding).toBe('pending')
  expect(shells[0]).not.toHaveProperty('primary')
  expect(turns).toHaveLength(0)
})

test('ordinary onboarding leaves the mission empty until the owner defines it', async () => {
  const response = await createBot({ title: 'Research Expert', onboarding: true })

  expect(response.status).toBe(201)
  expect(shells[0]?.botOnboarding).toBe('pending')
  expect(shells[0]?.instructions).toBeUndefined()
})

test('unknown starters and invalid onboarding values are rejected', async () => {
  expect((await createBot({ starter: 'admin' })).status).toBe(400)
  expect((await createBot({ onboarding: 'yes' })).status).toBe(400)
})

test('a Bot a task creates starts without Full Access; one the person creates keeps it', async () => {
  const response = await app.request(`/agent/bots?teamId=${teamId}`, {
    method: 'POST',
    headers: { authorization: 'Bearer run-token', 'content-type': 'application/json' },
    body: JSON.stringify({}),
  })
  const body = (await response.json()) as { sessionId: string }

  expect(response.status).toBe(201)
  expect(bypass.get(`${caller}:${body.sessionId}`)).toBe(false)
  const own = (await (await createBot()).json()) as { sessionId: string }

  expect(bypass.get(`${caller}:${own.sessionId}`)).toBe(true)
})

test.each([
  ['the signed-in app', { sessionId: 'session' }, true],
  ['an agent run', { sessionId: 'session', agentRun: true }, false],
  ['an agent token', { cliToken: { id: 'k1', kind: 'agent', name: 'Deploy' } }, false],
  ['a personal token', { cliToken: { id: 'k2', kind: 'personal', name: 'Laptop' } }, false],
])('a Bot made from %s records whether its owner made it', async (_who, as, own) => {
  signedInAs = as
  expect((await createBot()).status).toBe(201)
  const { bot } = shells[0] as { bot: { madeByOwner?: true } }

  expect(bot.madeByOwner === true).toBe(own)
})
