import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { recheckLinkedResources } from '@/lib/agent/resource-recheck'
import { encryptLinearSecret } from '@/lib/byos/secrets'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { teamByosBindings } from '@/models'

import { findConversationItemLink, saveConversationItemLink } from './links'
import { resolveNativeLinearResource } from './native-resources'
import { sealKey } from './seal'
import { linearGrants, linearItemLinks, linearKeys, tokenContext } from './store'

import type { LinearAccessAccount } from './access'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const sessionId = 'linear-card-session'
const ORG = 'org-card'
const ISSUE = 'uuid-card'
const OWN = 'lin_api_SINTETICO_CARTAO_PESSOAL_1234'
const OTHER_OWN = 'lin_api_SINTETICO_CARTAO_OUTRA_1234'
const TEAM = 'lin_workspace_SINTETICO_CARTAO_EQUIPE'
const saved = { ...config.byos.linear }
const savedKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const savedSwitch = process.env.MEXERICA_LINEAR
const bindingId = new ObjectId()
const TEAM_ACCOUNT = `workspace:${bindingId.toHexString()}`

const card = {
  id: 'card-1',
  key: `linear/${ORG}/${ISSUE}`,
  provider: 'linear' as const,
  integrationId: ORG,
  resourceId: ISSUE,
  title: 'MEX-9 Antes',
  url: 'https://linear.app/exemplo/issue/MEX-9/antes',
  state: 'Backlog',
  stateType: 'backlog',
  linkedAt: '2026-12-01T12:00:00.000Z',
}

let readers: string[] = []

const linear = async (_url: string, init?: RequestInit) => {
  readers.push((new Headers(init?.headers).get('authorization') ?? '').replace(/^Bearer /u, ''))

  return Response.json({
    data: {
      issue: {
        id: ISSUE,
        identifier: 'MEX-9',
        title: 'Depois',
        url: 'https://linear.app/exemplo/issue/MEX-9/depois',
        state: { name: 'Em andamento', type: 'started' },
      },
    },
  })
}

async function addKey(token: string, status: 'active' | 'reconnect' = 'active') {
  const _id = new ObjectId()

  await linearKeys().insertOne({
    _id,
    teamId,
    userId,
    membership: 0,
    linearUser: _id.toHexString(),
    linearName: 'Ana',
    organizationId: ORG,
    organizationName: 'Org Exemplo',
    organizationUrlKey: 'exemplo',
    name: 'Linear',
    token: sealKey(token, tokenContext({ _id })),
    tokenTail: '1234',
    status,
    createdAt: new Date(),
    updatedAt: new Date(),
  })

  return `key:${_id.toHexString()}`
}

const linkWith = (id: string) =>
  saveConversationItemLink({
    ctx: { userId, teamId, sessionId } as PreviewToolContext,
    account: { id, organizationId: ORG } as LinearAccessAccount,
    issueId: ISSUE,
    attachmentId: null,
  })

const conversation = async () =>
  (await agentConversations().findOne({ sessionId, teamId })) as AgentConversation

const refresh = async (humanTurn = true) =>
  resolveNativeLinearResource(
    await conversation(),
    userId,
    { provider: 'linear', workspaceId: ORG, issueId: ISSUE },
    { resourceId: ISSUE },
    { fetch: linear, access: { directChat: { humanTurn: async () => humanTurn } } },
  )

describe.skipIf(!process.env.TEST_MONGODB_URI)('a linked Linear item on the chat card', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  afterAll(async () => {
    Object.assign(config.byos.linear, saved)
    if (savedKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = savedKey
    if (savedSwitch !== undefined) process.env.MEXERICA_LINEAR = savedSwitch
    await closeDb()
  })

  beforeEach(async () => {
    readers = []
    Object.assign(config.byos.linear, saved, {
      encryptionKey: 'b'.repeat(64),
      encryptionKeyId: 'default',
    })
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'b'.repeat(64)
    delete process.env.MEXERICA_LINEAR
    await Promise.all([
      linearItemLinks().deleteMany({ teamId }),
      linearKeys().deleteMany({ teamId }),
      linearGrants().deleteMany({ teamId }),
      teamByosBindings().deleteMany({ _id: new ObjectId(teamId) }),
      teams().deleteMany({ _id: new ObjectId(teamId) }),
      agentConversations().deleteMany({ sessionId }),
    ])
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Equipe',
      avatarUrl: '',
      ownerID: new ObjectId(userId),
      contactEmails: [],
      members: [{ userId: new ObjectId(userId), role: 'EDITOR', joinedAt: new Date() }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await teamByosBindings().insertOne({
      _id: new ObjectId(teamId),
      linearWorkspaces: [
        {
          id: bindingId,
          label: 'Equipe',
          workspaceId: ORG,
          workspaceName: 'Org Exemplo',
          organizationUrlKey: 'exemplo',
          accountId: 'equipe',
          accountName: 'Equipe',
          scope: 'read,write',
          encryptedAccessToken: encryptLinearSecret(TEAM),
          encryptedRefreshToken: null,
          accessTokenExpiresAt: new Date(Date.now() + 3600_000),
          createdAt: new Date(),
          access: {
            memberAllowList: ['*'],
            ownerUserId: userId,
            updatedAt: new Date(),
            updatedBy: userId,
          },
        },
      ],
    } as never)
    await agentConversations().insertOne({
      sessionId,
      userId,
      teamId,
      title: 'Bot',
      avatar: 'a',
      kind: 'agent',
      linkedResources: [card],
      credentialAccess: { linearWorkspaceIds: [bindingId.toHexString()] },
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
  })

  test('is read with the own account that linked it, not another one of the same organization', async () => {
    await addKey(OTHER_OWN)
    await linkWith(await addKey(OWN))

    expect(await refresh()).toMatchObject({ title: 'MEX-9 Depois' })
    expect(readers).toEqual([OWN])
  })

  test('is never read with the team account while the own one waits to be reconnected', async () => {
    await linkWith(await addKey(OWN, 'reconnect'))

    await expect(refresh()).rejects.toMatchObject({ code: 'credential_not_selected' })
    expect(readers).toEqual([])
  })

  test('after the own account is removed, only another own account reads it', async () => {
    await linkWith(await addKey(OWN))
    await linearKeys().deleteMany({ teamId })

    await expect(refresh()).rejects.toMatchObject({ code: 'credential_not_selected' })
    expect(readers).toEqual([])
    await addKey(OTHER_OWN)
    expect(await refresh()).toMatchObject({ title: 'MEX-9 Depois' })
    expect(readers).toEqual([OTHER_OWN])
  })

  test('linked with the team account keeps refreshing with it, in a human turn or not', async () => {
    await addKey(OWN)
    await linkWith(TEAM_ACCOUNT)

    expect(await refresh()).toMatchObject({ title: 'MEX-9 Depois' })
    expect(await refresh(false)).toMatchObject({ title: 'MEX-9 Depois' })
    expect(readers).toEqual([TEAM, TEAM])
  })

  test('linking again with the team account is what lets the team one read it', async () => {
    await linkWith(await addKey(OWN, 'reconnect'))
    await linkWith(TEAM_ACCOUNT)

    expect(
      await findConversationItemLink({ teamId, sessionId, orgId: ORG, issueId: ISSUE }),
    ).toMatchObject({ account: TEAM_ACCOUNT })
    expect(await refresh()).toMatchObject({ title: 'MEX-9 Depois' })
    expect(readers).toEqual([TEAM])
  })

  test('the check the open chat starts leaves the card as it was, or updates a team one', async () => {
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(
      linear as unknown as typeof fetch,
    )
    const now = Date.now()

    try {
      await linkWith(await addKey(OWN))
      await recheckLinkedResources(await conversation(), now)
      expect(readers).toEqual([])
      expect((await conversation()).linkedResources?.[0]).toMatchObject({
        title: card.title,
        state: card.state,
      })
      await linkWith(TEAM_ACCOUNT)
      await recheckLinkedResources(await conversation(), now + 6 * 60_000)
      expect(readers).toEqual([TEAM])
      expect((await conversation()).linkedResources?.[0]).toMatchObject({
        title: 'MEX-9 Depois',
        state: 'Em andamento',
      })
    } finally {
      fetchSpy.mockRestore()
    }
  })
})
