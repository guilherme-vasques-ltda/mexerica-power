import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, setConversationPreviewContext } from '@/lib/agent/db'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { encryptLinearSecret } from '@/lib/byos/secrets'
import { closeDb, connectDb, mongo } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { personalCredentials, teamByosBindings } from '@/models'

import { usableLinearAccounts } from './access'
import { connectAccount } from './connect'
import { fakeLinear } from './linear.fixture'
import { linearGrants, linearKeys, ready } from './store'
import { confirmLinearTask, previewLinearTask } from './task-service'
import { cleanTaskFixtures, taskFixture } from './task.fixture'
import { LINEAR_TOOLS, linearToolDefinitions } from './tool-definitions'
import { linearToolModuleFor } from './tools'

import type { LinearAccessDeps } from './access'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { CommandStartedEvent } from 'mongodb'

const teamId = new ObjectId().toHexString()
const otherTeamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const BOT = 'linear-tools-bot-1'
const EVERY_TOOL = linearToolDefinitions.map((tool) => (tool as { name: string }).name)
const access: LinearAccessDeps = { directChat: { humanTurn: () => Promise.resolve(true) } }
const ctx: PreviewToolContext = {
  userId,
  teamId,
  sessionId: BOT,
  locale: 'en',
  turnKey: 'turn-1',
  turnOrigin: 'user',
  turnHuman: true,
}

const namesOf = async (deps: Parameters<typeof linearToolModuleFor>[1]) => {
  const module = await linearToolModuleFor(ctx, deps)
  const names = module.definitions.map((tool) => (tool as { name: string }).name)

  expect(Object.keys(module.handlers(ctx)).sort((a, b) => a.localeCompare(b))).toEqual(
    names.toSorted((a, b) => a.localeCompare(b)),
  )

  return names
}

/** The list this turn gets, and the one the four permission checks alone give. */
const built = () => namesOf({ access })
const checked = () =>
  namesOf({ accounts: (context, verb) => usableLinearAccounts(context, verb, access) })

async function connectKey(owner = userId, team = teamId) {
  const linear = fakeLinear()
  const { token } = linear.addAccount(owner)

  await connectAccount({ teamId: team, userId: owner, membership: 0 }, token, {
    fetch: linear.fetch,
  })
}

async function signIn(owner = userId, extra: Record<string, unknown> = {}) {
  await personalCredentials().insertOne({
    _id: new ObjectId(),
    userId: owner,
    provider: 'linear',
    providerUserId: `viewer-${owner}`,
    login: 'Ana',
    encryptedAccessToken: encryptLinearSecret('lin_oauth_SINTETICO_TOOLS'),
    encryptedRefreshToken: null,
    accessTokenExpiresAt: new Date(Date.now() + 3_600_000),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  } as never)
}

async function addWorkspace(memberAllowList: string[], ownerUserId = otherId) {
  const id = new ObjectId()

  await teamByosBindings().insertOne({
    _id: new ObjectId(teamId),
    linearWorkspaces: [
      {
        id,
        label: 'Equipe Linear',
        workspaceId: 'ws-team',
        workspaceName: 'Workspace Equipe',
        accountId: 'acct',
        accountName: null,
        scope: 'read,write',
        encryptedAccessToken: encryptLinearSecret('lin_workspace_SINTETICO_TOOLS'),
        createdAt: new Date(),
        access: { memberAllowList, ownerUserId, updatedAt: new Date(), updatedBy: ownerUserId },
      },
    ],
  } as never)
  await agentConversations().updateOne(
    { sessionId: BOT },
    { $set: { credentialAccess: { linearWorkspaceIds: [id.toHexString()] } as never } },
  )
}

async function clear() {
  await linearKeys().deleteMany({ userId: { $in: [userId, otherId] } })
  await linearGrants().deleteMany({ teamId })
  await personalCredentials().deleteMany({ userId: { $in: [userId, otherId] } })
  await teamByosBindings().deleteMany({ _id: new ObjectId(teamId) })
  await agentConversations().deleteMany({ sessionId: BOT })
  await teams().deleteMany({ _id: new ObjectId(teamId) })
}

/** The list, or the message of the error that stopped the build. */
const outcome = (list: Promise<string[]>) =>
  list.catch((error: unknown) => (error as Error).message)

const nothing = () => Promise.resolve()

// [who has what, how it is connected, whether this person's Bot gets the tools]
const CASES: [string, () => Promise<unknown>, boolean][] = [
  ['no Linear at all', nothing, false],
  ['a personal key', connectKey, true],
  ['a personal sign-in', signIn, true],
  ['a team workspace given to this person', () => addWorkspace([userId]), true],
  ['a team workspace shared with everyone', () => addWorkspace(['*']), true],
  ['a team workspace given only to someone else', () => addWorkspace([otherId]), false],
  ["another person's key", () => connectKey(otherId), false],
  ["another person's sign-in", () => signIn(otherId), false],
  ['a key of this person in another team', () => connectKey(userId, otherTeamId), false],
  ['a sign-in made for another team', () => signIn(userId, { teamId: otherTeamId }), false],
  ['a sign-in to reconnect', () => signIn(userId, { reconnectRequiredAt: new Date() }), false],
  [
    'a key to reconnect',
    async () => {
      await connectKey()
      await linearKeys().updateOne({ teamId, userId }, { $set: { status: 'reconnect' } })
    },
    false,
  ],
  [
    'a key from an earlier entry in the team',
    async () => {
      await connectKey()
      await linearKeys().updateOne({ teamId, userId }, { $set: { membership: 7 } })
    },
    false,
  ],
]

// Real Mongo, never the default database; Linear is simulated.
describe.skipIf(!process.env.TEST_MONGODB_URI)('Linear tools of a turn on MongoDB', () => {
  const saved = { ...config.byos.linear }
  const savedSwitch = process.env.MEXERICA_LINEAR
  const savedKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
  const redis = config.redis.enabled
  const migrate = config.migrateResourceLinks
  const runtime = config.claudeCodePreview.developmentRuntimeEndpoint
  const monitoring = mongo.options.monitorCommands
  let reads: string[] = []
  const record = ({ command, commandName }: CommandStartedEvent) => {
    if (commandName === 'find' || commandName === 'aggregate')
      reads.push(String(command[commandName]))
  }

  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    delete process.env.MEXERICA_LINEAR
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'b'.repeat(64)
    Object.assign(config.byos.linear, { encryptionKey: 'b'.repeat(64), encryptionKeyId: 'default' })
    config.redis.enabled = false
    config.migrateResourceLinks = false
    config.claudeCodePreview.developmentRuntimeEndpoint = {
      url: 'wss://runtime.example.invalid/acp',
      authKey: 'synthetic',
    }
    mongo.options.monitorCommands = true
    mongo.on('commandStarted', record)
    await connectDb()
    await ready()
  })

  afterAll(async () => {
    await clear()
    await cleanTaskFixtures()
    mongo.off('commandStarted', record)
    mongo.options.monitorCommands = monitoring
    config.redis.enabled = redis
    config.migrateResourceLinks = migrate
    config.claudeCodePreview.developmentRuntimeEndpoint = runtime
    Object.assign(config.byos.linear, saved)
    if (savedSwitch !== undefined) process.env.MEXERICA_LINEAR = savedSwitch
    if (savedKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = savedKey
    await closeDb()
  })

  beforeEach(async () => {
    await clear()
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Equipe Teste',
      avatarUrl: '',
      ownerID: new ObjectId(otherId),
      contactEmails: [],
      members: [userId, otherId].map((id) => ({
        userId: new ObjectId(id),
        role: 'EDITOR',
        joinedAt: new Date(0),
      })),
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await agentConversations().insertOne({
      sessionId: BOT,
      userId,
      teamId,
      avatar: '05-rembrandt',
      title: 'Bot',
    } as never)
  })

  test('without any Linear account a turn reads only what proves there is none', async () => {
    await agentConversations().updateOne(
      { sessionId: BOT },
      { $set: { credentialAccess: { allCredentials: true } as never } },
    )
    reads = []
    expect(await built()).toEqual([])
    expect(reads.toSorted((a, b) => a.localeCompare(b))).toEqual([
      'mexerica_linear_item_links',
      'mexerica_linear_keys',
      'personal_credentials',
      'team_byos_bindings',
    ])
  })

  test.each(CASES)('%s: the tools are the ones the four checks give', async (_name, seed, has) => {
    await seed()
    const names = await built()

    expect(names).toEqual(has ? EVERY_TOOL : [])
    expect(names).toEqual(await checked())
  })

  test('the tools appear on the first build after connecting and go after disconnecting', async () => {
    for (const connect of [connectKey, signIn, () => addWorkspace(['*'])]) {
      expect(await built()).toEqual([])
      await connect()
      expect(await built()).toEqual(EVERY_TOOL)
      await linearKeys().deleteMany({ teamId, userId })
      await personalCredentials().deleteMany({ userId })
      await teamByosBindings().deleteOne({ _id: new ObjectId(teamId) })
    }
    expect(await built()).toEqual([])
  })

  test.each(['mexerica_linear_keys', 'personal_credentials', 'team_byos_bindings'])(
    'a failed read of %s never hides the tools: the four checks decide',
    async (broken) => {
      const find = Reflect.get(Collection.prototype, 'find') as (...args: unknown[]) => unknown
      let failures = 0
      const failing = spyOn(Collection.prototype, 'find').mockImplementation(function (
        this: Collection,
        ...args: unknown[]
      ) {
        if (this.collectionName === broken && failures-- > 0) throw new Error('read failed')

        return find.apply(this, args)
      } as never)

      try {
        for (const connect of [connectKey, signIn, () => addWorkspace(['*'])]) {
          await connect()
          failures = 1
          expect(await built()).toEqual(EVERY_TOOL)
          failures = Infinity
          const alone = await outcome(checked())

          expect(await outcome(built())).toEqual(alone)
          failures = 0
          await linearKeys().deleteMany({ teamId, userId })
          await personalCredentials().deleteMany({ userId })
          await teamByosBindings().deleteOne({ _id: new ObjectId(teamId) })
        }
      } finally {
        failing.mockRestore()
      }
    },
  )

  test('a linked Task keeps its issue tool with no Linear account left', async () => {
    const f = await taskFixture()
    const preview = await previewLinearTask(f.owner, f.source, f)

    if (preview.kind !== 'draft') throw new Error('Expected a new draft')
    const { sessionId } = await confirmLinearTask(
      f.owner,
      {
        accountId: f.source.accountId,
        draft: preview.draft,
        projectId: f.projectId,
        botId: f.botId,
        request: 'My request',
        moveIssue: false,
      },
      f,
    )

    localQueues.delete(pendingKey(f.owner.userId, sessionId))
    await setConversationPreviewContext(sessionId, f.owner.teamId, {
      activeTurnKey: 'turn-1',
      activeTurnOrigin: 'user',
      activeTurnHuman: true,
    })
    await linearKeys().deleteMany({ teamId: f.owner.teamId })
    await personalCredentials().deleteMany({ userId: f.owner.userId })
    await teamByosBindings().deleteMany({ _id: new ObjectId(f.owner.teamId) })
    const module = await linearToolModuleFor({
      ...ctx,
      userId: f.owner.userId,
      teamId: f.owner.teamId,
      sessionId,
    })

    expect(module.definitions).toEqual([expect.objectContaining({ name: LINEAR_TOOLS.getIssue })])
  })
})
