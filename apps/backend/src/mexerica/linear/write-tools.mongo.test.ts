import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { resolveResource, resourceCredentialAllowed } from '@/lib/agent/session-resource-lookup'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { teamByosBindings } from '@/models'
import { config } from '@/config'
import { encryptLinearSecret } from '@/lib/byos/secrets'

import { findConversationItemLink, stableArgsHash } from './links'
import { nativeLinearResourceAllowed, resolveNativeLinearResource } from './native-resources'
import { consumeLinearToolCall, resetLinearLimits } from './limits'
import { sealKey } from './seal'
import { tokenContext, linearGrants, linearItemLinks, linearKeys, linearToolUsage } from './store'
import { linearToolModuleFor } from './tools'
import { LINEAR_TOOLS } from './tool-definitions'

import type { LinearAccessAccount } from './access'
import type { LinearToolDeps } from './tool-runtime'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const teamId = new ObjectId().toHexString()
const ownerId = new ObjectId().toHexString()
const sessionId = 'linear-write-session'
const TOKEN = 'lin_api_SINTETICO_ESCRITA_SEGREDO_123456'
const saved = { ...config.byos.linear }
const savedEnvKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY

const ctx = (overrides: Partial<PreviewToolContext> = {}): PreviewToolContext => ({
  userId: ownerId,
  conversationOwnerUserId: ownerId,
  teamId,
  sessionId,
  turnKey: 'turn-1',
  turnOrigin: 'user',
  turnHuman: true,
  locale: 'en',
  ...overrides,
})

const ownerAccount = (source: 'key' | 'workspace' = 'key'): LinearAccessAccount => {
  const connectionId = new ObjectId()

  return {
    id:
      source === 'key'
        ? `key:${connectionId.toHexString()}`
        : `workspace:${connectionId.toHexString()}`,
    source,
    name: 'Linear',
    linearUser: 'Ana',
    organizationId: 'org-1',
    organization: { name: 'Org Exemplo', urlKey: 'exemplo' },
    handle:
      source === 'key'
        ? {
            source: 'key',
            connectionId,
            envelope: sealKey(TOKEN, tokenContext({ _id: connectionId })),
            userId: ownerId,
          }
        : {
            source: 'workspace',
            teamId: new ObjectId(teamId),
            binding: {
              id: connectionId,
              label: 'Time',
              workspaceId: 'org-1',
              workspaceName: 'Org Exemplo',
              organizationUrlKey: 'exemplo',
              accountId: 'ana',
              accountName: 'Ana',
              scope: 'read,write',
              encryptedAccessToken: encryptLinearSecret(TOKEN),
              encryptedRefreshToken: null,
              accessTokenExpiresAt: new Date(Date.now() + 3600_000),
              createdAt: new Date(),
            } as never,
          },
  }
}

const chat = (group = false) => ({
  sessionId,
  userId: ownerId,
  teamId,
  title: 'Bot',
  avatar: 'a',
  kind: 'agent',
  ...(group ? { group: true as const } : {}),
})

async function seedConversation(extra: Record<string, unknown> = {}) {
  await agentConversations().deleteMany({ sessionId })
  await agentConversations().insertOne({
    _id: new ObjectId(),
    sessionId,
    userId: ownerId,
    teamId,
    title: 'Bot',
    avatar: 'a',
    kind: 'agent',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  } as never)
}

type FailedCreate = 'store' | 'drop'
type FakeOptions = {
  duplicateIssueCreate?: boolean
  failIssueCreateResponse?: FailedCreate
  failIssueLabelCreateResponse?: FailedCreate
  failCommentCreateResponse?: FailedCreate
  failProjectUpdateCreateResponse?: FailedCreate
}

function fakeFetch(options: FakeOptions = {}) {
  const calls: { query: string; variables: Record<string, unknown> }[] = []
  const existing = {
    issues: new Map<string, Record<string, unknown>>(),
    comments: new Map<string, Record<string, unknown>>(),
    labels: new Map<string, Record<string, unknown>>(),
    projectUpdates: new Map<string, Record<string, unknown>>(),
    relations: new Map<string, Record<string, unknown>>(),
  }
  let attachmentCounter = 0
  const graphqlError = (message: string) =>
    new Response(JSON.stringify({ errors: [{ message }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as {
      query: string
      variables?: Record<string, unknown>
    }
    const query = body.query
    const variables = body.variables ?? {}

    calls.push({ query, variables })
    const input = (variables.input ?? {}) as Record<string, unknown>
    const issue = {
      id: 'uuid-1',
      identifier: 'MEX-123',
      title: 'Issue existente',
      url: 'https://linear.app/exemplo/issue/MEX-123/issue-existente',
      state: { id: 'state-prog', name: 'Em andamento', type: 'started' },
      assignee: { id: 'user-1', name: 'Ana' },
      team: { id: 'team-1', name: 'Produto', key: 'MEX' },
      project: { id: 'project-1', name: 'App' },
      cycle: { id: 'cycle-1', name: 'Ciclo 1', number: 1 },
      labels: { nodes: [{ id: 'label-1', name: 'bug' }] },
      priority: 2,
      priorityLabel: 'High',
    }
    let data: unknown

    if (query.includes('LinearIssueById')) {
      const found = existing.issues.get(String(variables.id))

      if (!found) return graphqlError('Entity Issue not found')
      data = { issue: found }
    } else if (query.includes('LinearCommentById')) {
      const found = existing.comments.get(String(variables.id))

      if (!found) return graphqlError('Entity Comment not found')
      data = { comment: found }
    } else if (query.includes('LinearIssueLabelById')) {
      const found = existing.labels.get(String(variables.id))

      if (!found) return graphqlError('Entity IssueLabel not found')
      data = { issueLabel: found }
    } else if (query.includes('LinearProjectUpdateById')) {
      const found = existing.projectUpdates.get(String(variables.id))

      if (!found) return graphqlError('Entity ProjectUpdate not found')
      data = { projectUpdate: found }
    } else if (query.includes('LinearIssueRelationById')) {
      const found = existing.relations.get(String(variables.id))

      if (!found) return graphqlError('Entity IssueRelation not found')
      data = { issueRelation: found }
    } else if (query.includes('LinearTeamId'))
      data = { team: { id: 'team-1', name: 'Produto', key: 'MEX' } }
    else if (query.includes('LinearIssueWriteContext'))
      data = {
        issue: {
          id: 'uuid-1',
          identifier: 'MEX-123',
          title: 'Issue existente',
          url: 'https://linear.app/exemplo/issue/MEX-123/issue-existente',
          team: { id: 'team-1', name: 'Produto', key: 'MEX' },
          state: { id: 'state-prog', name: 'Em andamento', type: 'started' },
          labels: { nodes: [{ id: 'label-1', name: 'bug' }] },
        },
      }
    else if (query.includes('LinearTeamStates'))
      data = {
        workflowStates: {
          nodes: [
            { id: 'state-back', name: 'Backlog', type: 'backlog', position: 0 },
            { id: 'state-prog', name: 'Em andamento', type: 'started', position: 1 },
          ],
        },
      }
    else if (query.includes('LinearTeamLabels'))
      data = {
        team: {
          labels: {
            nodes: [
              { id: 'label-1', name: 'bug' },
              { id: 'label-2', name: 'urgente' },
            ],
          },
        },
      }
    else if (query.includes('LinearResolveIssue'))
      data = {
        issue: {
          id: 'uuid-1',
          identifier: 'MEX-123',
          title: 'Issue existente',
          url: 'https://linear.app/exemplo/issue/MEX-123/issue-existente',
          state: { name: 'Em andamento', type: 'started' },
        },
      }
    else if (query.includes('issueCreate')) {
      if (options.duplicateIssueCreate) {
        const id = String(input.id)
        const planted = {
          ...issue,
          id,
          identifier: 'MEX-201',
          title: input.title,
          url: 'https://linear.app/exemplo/issue/MEX-201/repetida',
        }

        existing.issues.set(id, planted)

        return graphqlError(`Entity Issue with id ${id} already exists`)
      }
      const created = {
        ...issue,
        id: 'uuid-new',
        identifier: 'MEX-200',
        title: input.title,
        url: 'https://linear.app/exemplo/issue/MEX-200/nova',
      }

      if (typeof input.id === 'string' && options.failIssueCreateResponse !== 'drop')
        existing.issues.set(input.id, created)
      if (options.failIssueCreateResponse)
        return new Response(JSON.stringify({ errors: [{ message: 'boom' }] }), {
          status: 502,
          headers: { 'content-type': 'application/json' },
        })
      data = { issueCreate: { success: true, issue: created } }
    } else if (query.includes('issueUpdate'))
      data = {
        issueUpdate: {
          success: true,
          issue: {
            ...issue,
            title: (input.title as string) ?? issue.title,
            state: input.stateId
              ? { id: input.stateId, name: 'Backlog', type: 'backlog' }
              : issue.state,
            cycle: input.cycleId === null ? null : issue.cycle,
            project: input.projectId === null ? null : issue.project,
          },
        },
      }
    else if (query.includes('issueAddLabel'))
      data = {
        issueAddLabel: {
          success: true,
          issue: {
            ...issue,
            labels: {
              nodes: [
                { id: 'label-1', name: 'bug' },
                { id: 'label-2', name: 'urgente' },
              ],
            },
          },
        },
      }
    else if (query.includes('issueRemoveLabel'))
      data = { issueRemoveLabel: { success: true, issue: { ...issue, labels: { nodes: [] } } } }
    else if (query.includes('commentCreate')) {
      const comment = {
        id: 'comment-1',
        body: input.body,
        url: 'https://linear.app/comment/1',
        createdAt: '2026-12-01T10:00:00Z',
      }

      if (typeof input.id === 'string' && options.failCommentCreateResponse !== 'drop')
        existing.comments.set(input.id, comment)
      if (options.failCommentCreateResponse)
        return new Response(JSON.stringify({ errors: [{ message: 'boom' }] }), {
          status: 502,
          headers: { 'content-type': 'application/json' },
        })
      data = { commentCreate: { success: true, comment } }
    } else if (query.includes('issueLabelCreate')) {
      const label = { id: 'label-new', name: input.name, color: input.color ?? null }

      if (typeof input.id === 'string' && options.failIssueLabelCreateResponse !== 'drop')
        existing.labels.set(input.id, label)
      if (options.failIssueLabelCreateResponse)
        return new Response(JSON.stringify({ errors: [{ message: 'boom' }] }), {
          status: 502,
          headers: { 'content-type': 'application/json' },
        })
      data = { issueLabelCreate: { success: true, issueLabel: label } }
    } else if (query.includes('projectUpdateCreate')) {
      const projectUpdate = {
        id: 'update-1',
        body: input.body,
        health: input.health ?? null,
        url: 'https://linear.app/update/1',
        createdAt: '2026-12-01T10:00:00Z',
      }

      if (typeof input.id === 'string' && options.failProjectUpdateCreateResponse !== 'drop')
        existing.projectUpdates.set(input.id, projectUpdate)
      if (options.failProjectUpdateCreateResponse)
        return new Response(JSON.stringify({ errors: [{ message: 'boom' }] }), {
          status: 502,
          headers: { 'content-type': 'application/json' },
        })
      data = { projectUpdateCreate: { success: true, projectUpdate } }
    } else if (query.includes('issueRelationCreate')) {
      const relation = {
        id: 'rel-1',
        type: input.type,
        relatedIssue: { id: input.relatedIssueId, identifier: 'MEX-124', title: 'Outra' },
      }

      if (typeof input.id === 'string') existing.relations.set(input.id, relation)
      data = { issueRelationCreate: { success: true, issueRelation: relation } }
    } else if (query.includes('attachmentLink')) {
      const payload = {
        success: true,
        attachment: {
          id: `att-${++attachmentCounter}`,
          title: variables.title,
          url: variables.url,
        },
      }

      data = query.includes('attachmentLinkGitHubPR')
        ? { attachmentLinkGitHubPR: payload }
        : query.includes('attachmentLinkGitLabMR')
          ? { attachmentLinkGitLabMR: payload }
          : { attachmentLinkURL: payload }
    } else data = {}

    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  return { fetchImpl, calls, existing }
}

function uncertainLookup(fake: ReturnType<typeof fakeFetch>, marker: string) {
  let failing = true
  const fetchImpl = async (url: string, init: RequestInit) => {
    const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as {
      query?: string
    }

    if (failing && (body.query ?? '').includes(marker))
      return new Response(JSON.stringify({ errors: [{ message: 'lookup failed' }] }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      })

    return fake.fetchImpl(url, init)
  }

  return {
    fetchImpl,
    stop: () => {
      failing = false
    },
  }
}

function deps(
  fake: ReturnType<typeof fakeFetch>,
  account: LinearAccessAccount,
  overrides: Partial<LinearToolDeps> = {},
): LinearToolDeps {
  return {
    accounts: async () => [account],
    fetch: fake.fetchImpl,
    consumeLimit: async () => {},
    actorVerified: async () => true,
    access: {
      directChat: {
        conversation: async () => chat(false) as never,
        humanTurn: async () => true,
        member: async () => true,
      },
    },
    ...overrides,
  }
}

function groupedDeps(
  fake: ReturnType<typeof fakeFetch>,
  account: LinearAccessAccount,
): LinearToolDeps {
  return deps(fake, account, {
    access: {
      directChat: {
        conversation: async () => chat(true) as never,
        humanTurn: async () => true,
        member: async () => true,
      },
    },
  })
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Linear native write tools on MongoDB', () => {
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
    if (savedEnvKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = savedEnvKey
    await closeDb()
  })

  beforeEach(async () => {
    Object.assign(config.byos.linear, saved, {
      encryptionKey: 'b'.repeat(64),
      encryptionKeyId: 'default',
    })
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'b'.repeat(64)
    delete process.env.MEXERICA_LINEAR
    resetLinearLimits()
    await Promise.all([
      linearItemLinks().deleteMany({}),
      linearToolUsage().deleteMany({}),
      linearKeys().deleteMany({}),
      linearGrants().deleteMany({}),
      teamByosBindings().deleteMany({ _id: new ObjectId(teamId) }),
      teams().deleteMany({ _id: new ObjectId(teamId) }),
    ])
    await seedConversation()
  })

  test('creates an issue, links it to the conversation and is idempotent on retry', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    const module = await linearToolModuleFor(ctx(), deps(fake, account))
    const handler = module.handlers(ctx())[LINEAR_TOOLS.createIssue]!

    const first = await handler({ team: 'MEX', title: 'Nova issue', description: 'Texto' })

    expect(first.isError).toBeUndefined()
    expect(JSON.stringify(first)).not.toContain(TOKEN)
    const result = first.structuredContent as { issue: { id: string; identifier: string } }
    const createCalls = fake.calls.filter((call) => call.query.includes('issueCreate'))

    expect(result.issue).toMatchObject({ id: 'uuid-new', identifier: 'MEX-200' })
    expect(createCalls).toHaveLength(1)
    const createInput = createCalls[0]!.variables.input as { id?: string }
    const storedOperation = await linearItemLinks().findOne({
      teamId,
      kind: 'operation',
      opKey: `${account.id}:create_issue:team:MEX:Nova issue`,
    })

    expect(createInput.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
    )
    expect(storedOperation?.clientId).toBe(createInput.id)
    const conversation = await agentConversations().findOne({ sessionId, teamId })
    const linked = conversation?.linkedResources ?? []

    expect(linked[0]).toMatchObject({
      provider: 'linear',
      integrationId: 'org-1',
      resourceId: 'uuid-new',
      key: 'linear/org-1/uuid-new',
    })
    const again = await handler({ team: 'MEX', title: 'Nova issue', description: 'Texto' })

    expect(again.isError).toBeUndefined()
    expect((again.structuredContent as { issue: { id: string } }).issue.id).toBe('uuid-new')
    expect(fake.calls.filter((call) => call.query.includes('issueCreate'))).toHaveLength(1)
  })

  test('stamps issue creation and comments outside a direct chat and blocks edits there', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    const grouped = await linearToolModuleFor(ctx(), groupedDeps(fake, account))
    const direct = await linearToolModuleFor(ctx(), deps(fake, account))

    const created = await grouped.handlers(ctx())[LINEAR_TOOLS.createIssue]!({
      team: 'MEX',
      title: 'Nova issue',
      description: 'Texto da pessoa',
    })

    expect(created.isError).toBeUndefined()
    const createInput = fake.calls.find((call) => call.query.includes('issueCreate'))!.variables
      .input as { description: string }

    expect(createInput.description).toContain('Texto da pessoa')
    expect(createInput.description).toContain('Mexerica bot')
    const comment = await grouped.handlers(ctx())[LINEAR_TOOLS.comment]!({
      issue: 'MEX-123',
      body: 'Comentário',
    })

    expect(comment.isError).toBeUndefined()
    const commentInput = fake.calls.find((call) => call.query.includes('commentCreate'))!.variables
      .input as { body: string }

    expect(commentInput.body).toContain('Comentário')
    expect(commentInput.body).toContain('Mexerica bot')
    const edit = await grouped.handlers(ctx())[LINEAR_TOOLS.updateIssue]!({
      issue: 'MEX-123',
      title: 'Novo',
    })

    expect(edit.isError).toBe(true)
    expect((edit.content[0] as { text: string }).text).toContain('linear_not_allowed')
    expect(fake.calls.some((call) => call.query.includes('issueUpdate'))).toBe(false)
    const directComment = await direct.handlers(ctx())[LINEAR_TOOLS.comment]!({
      issue: 'MEX-123',
      body: 'Direto',
    })

    expect(directComment.isError).toBeUndefined()
    const directBody = fake.calls.filter((call) => call.query.includes('commentCreate')).at(-1)!
      .variables.input as { id?: string; body: string }

    expect(directBody.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
    )
    expect(directBody.body).toBe('Direto')
  })

  test('stamps labels and project updates outside a direct chat without exposing the token', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    const grouped = await linearToolModuleFor(ctx(), groupedDeps(fake, account))
    const created = await grouped.handlers(ctx())[LINEAR_TOOLS.createLabel]!({
      team: 'MEX',
      name: 'prioridade',
      description: 'Etiqueta da equipe',
    })

    expect(created.isError).toBeUndefined()
    const labelInput = fake.calls.find((call) => call.query.includes('issueLabelCreate'))!.variables
      .input as { id?: string; name: string; description: string }

    expect(labelInput.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
    )
    expect(labelInput.description).toContain('Etiqueta da equipe')
    expect(labelInput.description).toContain('Mexerica bot')
    const update = await grouped.handlers(ctx())[LINEAR_TOOLS.projectUpdate]!({
      project: 'project-1',
      body: 'Avanço do projeto',
      health: 'onTrack',
    })

    expect(update.isError).toBeUndefined()
    const updateInput = fake.calls.find((call) => call.query.includes('projectUpdateCreate'))!
      .variables.input as { id?: string; projectId: string; body: string; health: string }

    expect(updateInput.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
    )
    expect(updateInput).toMatchObject({ projectId: 'project-1', health: 'onTrack' })
    expect(updateInput.body).toContain('Avanço do projeto')
    expect(updateInput.body).toContain('Mexerica bot')
    for (const result of [created, update]) {
      expect(JSON.stringify(result)).not.toContain(TOKEN)
      expect(JSON.stringify(result)).not.toContain('envelope')
    }
  })

  test('stamps labels, project updates and issues when optional text is empty outside a direct chat', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    const grouped = await linearToolModuleFor(ctx(), groupedDeps(fake, account))
    const label = await grouped.handlers(ctx())[LINEAR_TOOLS.createLabel]!({
      team: 'MEX',
      name: 'sem-descricao',
    })

    expect(label.isError).toBeUndefined()
    const labelInput = fake.calls.find((call) => call.query.includes('issueLabelCreate'))!.variables
      .input as { name: string; description: string }

    expect(labelInput.description).toContain('Mexerica bot')
    expect(labelInput.description).not.toContain('sem-descricao')
    const update = await grouped.handlers(ctx())[LINEAR_TOOLS.projectUpdate]!({
      project: 'project-1',
    })

    expect(update.isError).toBeUndefined()
    const updateInput = fake.calls.find((call) => call.query.includes('projectUpdateCreate'))!
      .variables.input as { projectId: string; body: string }

    expect(updateInput.body).toContain('Mexerica bot')
    const issue = await grouped.handlers(ctx())[LINEAR_TOOLS.createIssue]!({
      team: 'MEX',
      title: 'Issue sem descricao',
    })

    expect(issue.isError).toBeUndefined()
    const issueInput = fake.calls.find((call) => call.query.includes('issueCreate'))!.variables
      .input as { title: string; description: string }

    expect(issueInput.description).toContain('Mexerica bot')
    for (const result of [label, update, issue]) {
      expect(JSON.stringify(result)).not.toContain(TOKEN)
      expect(JSON.stringify(result)).not.toContain('envelope')
    }
  })

  test('runs two identical overlapping tool calls through Linear only once', async () => {
    const fake = fakeFetch()
    const slowFetch = async (url: string, init: RequestInit) => {
      if (typeof init.body === 'string' && init.body.includes('issueCreate'))
        await new Promise((resolve) => setTimeout(resolve, 150))

      return fake.fetchImpl(url, init)
    }
    const account = ownerAccount()
    const module = await linearToolModuleFor(ctx(), {
      ...deps(fake, account),
      fetch: slowFetch,
    })
    const handlers = module.handlers(ctx())
    const args = { team: 'MEX', title: 'Operacao concorrente' }
    const [first, second] = await Promise.all([
      handlers[LINEAR_TOOLS.createIssue]!(args),
      handlers[LINEAR_TOOLS.createIssue]!(args),
    ])

    expect(first.isError).toBeUndefined()
    expect(second.isError).toBeUndefined()
    expect((first.structuredContent as { issue: { id: string } }).issue.id).toBe(
      (second.structuredContent as { issue: { id: string } }).issue.id,
    )
    expect(fake.calls.filter((call) => call.query.includes('issueCreate'))).toHaveLength(1)
  })

  test('resumes an operation whose owner lease expired', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    const args = { team: 'MEX', title: 'Lease expirada' }
    const opKey = `${account.id}:create_issue:team:MEX:Lease expirada`
    const now = Date.now()

    await linearItemLinks().insertOne({
      _id: new ObjectId(),
      teamId,
      userId: ownerId,
      account: account.id,
      orgId: 'org-1',
      issueId: '',
      kind: 'operation',
      opKey,
      turnKey: 'turn-1',
      callNo: 1,
      argsHash: stableArgsHash(args),
      state: 'pending',
      partial: {},
      owner: 'processo-que-caiu',
      leaseUntil: new Date(now - 1000),
      createdAt: new Date(now - 10_000),
      updatedAt: new Date(now - 10_000),
      expiresAt: new Date(now + 86_400_000),
    })
    const handlers = (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())
    const result = await handlers[LINEAR_TOOLS.createIssue]!(args)

    expect(result.isError).toBeUndefined()
    expect(fake.calls.filter((call) => call.query.includes('issueCreate'))).toHaveLength(1)
    const stored = await linearItemLinks().findOne({ opKey, kind: 'operation' })

    expect(stored?.state).toBe('done')
    expect(stored?.owner).toBeUndefined()
    expect(stored?.leaseUntil).toBeUndefined()
  })

  test('renews the lease during a slow Linear call so a later identical call does not create again', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    let createStarted: () => void = () => {}
    const started = new Promise<void>((resolve) => {
      createStarted = resolve
    })
    const slowFetch = async (url: string, init: RequestInit) => {
      if (typeof init.body === 'string' && init.body.includes('issueCreate')) {
        createStarted()
        await new Promise((resolve) => setTimeout(resolve, 700))
      }

      return fake.fetchImpl(url, init)
    }
    const module = await linearToolModuleFor(ctx(), {
      ...deps(fake, account),
      fetch: slowFetch,
      operationLeaseMs: 300,
    })
    const handlers = module.handlers(ctx())
    const args = { team: 'MEX', title: 'Provedor lento' }
    const firstPromise = handlers[LINEAR_TOOLS.createIssue]!(args)

    await started
    await new Promise((resolve) => setTimeout(resolve, 400))
    const secondPromise = handlers[LINEAR_TOOLS.createIssue]!(args)
    const [first, second] = await Promise.all([firstPromise, secondPromise])

    expect(first.isError).toBeUndefined()
    expect(second.isError).toBeUndefined()
    const firstId = (first.structuredContent as { issue: { id: string } }).issue.id

    expect((second.structuredContent as { issue: { id: string } }).issue.id).toBe(firstId)
    expect(fake.calls.filter((call) => call.query.includes('issueCreate'))).toHaveLength(1)
    const stored = await linearItemLinks().findOne({
      teamId,
      kind: 'operation',
      opKey: `${account.id}:create_issue:team:MEX:Provedor lento`,
    })

    expect(stored?.state).toBe('done')
    expect(stored?.clientId).toBeTruthy()
  })

  test('resumes an expired operation by looking up the created item instead of creating again', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    const args = { team: 'MEX', title: 'Criada antes da queda' }
    const opKey = `${account.id}:create_issue:team:MEX:Criada antes da queda`
    const clientId = '11111111-1111-4111-8111-111111111111'
    const now = Date.now()

    fake.existing.issues.set(clientId, {
      id: clientId,
      identifier: 'MEX-205',
      title: args.title,
      url: 'https://linear.app/exemplo/issue/MEX-205/criada-antes',
    })
    await linearItemLinks().insertOne({
      _id: new ObjectId(),
      teamId,
      userId: ownerId,
      account: account.id,
      orgId: 'org-1',
      issueId: '',
      kind: 'operation',
      opKey,
      turnKey: 'turn-1',
      callNo: 1,
      argsHash: stableArgsHash(args),
      clientId,
      state: 'pending',
      partial: {},
      owner: 'processo-que-caiu',
      leaseUntil: new Date(now - 1000),
      createdAt: new Date(now - 10_000),
      updatedAt: new Date(now - 10_000),
      expiresAt: new Date(now + 86_400_000),
    })
    const handlers = (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())
    const result = await handlers[LINEAR_TOOLS.createIssue]!(args)

    expect(result.isError).toBeUndefined()
    expect((result.structuredContent as { issue: { id: string } }).issue.id).toBe(clientId)
    expect(fake.calls.filter((call) => call.query.includes('issueCreate'))).toHaveLength(0)
    expect(fake.calls.find((call) => call.query.includes('LinearIssueById'))?.variables.id).toBe(
      clientId,
    )
    expect((await linearItemLinks().findOne({ opKey, kind: 'operation' }))?.state).toBe('done')
  })

  test('treats a create refused because the client id already exists as done', async () => {
    const fake = fakeFetch({ duplicateIssueCreate: true })
    const account = ownerAccount()
    const handlers = (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())
    const args = { team: 'MEX', title: 'Id ja existe' }
    const result = await handlers[LINEAR_TOOLS.createIssue]!(args)

    expect(result.isError).toBeUndefined()
    const issue = (result.structuredContent as { issue: { id: string; identifier: string } }).issue

    expect(issue).toMatchObject({ identifier: 'MEX-201' })
    expect(issue.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
    )
    expect(fake.calls.filter((call) => call.query.includes('issueCreate'))).toHaveLength(1)
    expect(
      fake.calls.filter((call) => call.query.includes('LinearIssueById')).at(-1)?.variables.id,
    ).toBe(issue.id)
    const stored = await linearItemLinks().findOne({
      teamId,
      kind: 'operation',
      opKey: `${account.id}:create_issue:team:MEX:Id ja existe`,
    })

    expect(stored?.state).toBe('done')
    expect(stored?.clientId).toBe(issue.id)
  })

  test('resumes comments, labels, project updates and relations by their client id', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    const now = Date.now()
    const seed = async (
      operation: string,
      target: string,
      args: Record<string, unknown>,
      clientId: string,
    ) => {
      await linearItemLinks().insertOne({
        _id: new ObjectId(),
        teamId,
        userId: ownerId,
        account: account.id,
        orgId: 'org-1',
        issueId: '',
        kind: 'operation',
        opKey: `${account.id}:${operation}:${target}`,
        turnKey: 'turn-1',
        callNo: 1,
        argsHash: stableArgsHash(args),
        clientId,
        state: 'pending',
        partial: {},
        owner: 'processo-que-caiu',
        leaseUntil: new Date(now - 1000),
        createdAt: new Date(now - 10_000),
        updatedAt: new Date(now - 10_000),
        expiresAt: new Date(now + 86_400_000),
      })
    }
    const labelId = '22222222-2222-4222-8222-222222222222'
    const updateId = '33333333-3333-4333-8333-333333333333'
    const commentId = '44444444-4444-4444-8444-444444444444'
    const relationId = '55555555-5555-4555-8555-555555555555'
    const labelArgs = { team: 'MEX', name: 'prioridade' }
    const updateArgs = { project: 'project-1', body: 'Avanco' }
    const commentArgs = { issue: 'MEX-123', body: 'Comentario' }
    const relationArgs = {
      issue: 'MEX-123',
      relatedIssue: 'MEX-124',
      relation: 'blocks',
    }

    fake.existing.labels.set(labelId, { id: labelId, name: 'prioridade', color: null })
    fake.existing.projectUpdates.set(updateId, {
      id: updateId,
      body: 'Avanco',
      health: null,
      url: 'https://linear.app/update/2',
      createdAt: '2026-12-01T10:00:00Z',
    })
    fake.existing.comments.set(commentId, {
      id: commentId,
      body: 'Comentario',
      url: 'https://linear.app/comment/2',
      createdAt: '2026-12-01T10:00:00Z',
    })
    fake.existing.relations.set(relationId, {
      id: relationId,
      type: 'blocks',
      relatedIssue: { id: 'uuid-124', identifier: 'MEX-124', title: 'Outra' },
    })
    await seed('create_label', 'team:MEX:prioridade', labelArgs, labelId)
    await seed('project_update', 'project:project-1', updateArgs, updateId)
    await seed('comment', 'issue:MEX-123', commentArgs, commentId)
    await seed('relate_issues', 'issue:MEX-123:MEX-124:blocks', relationArgs, relationId)
    const handlers = (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())
    const label = await handlers[LINEAR_TOOLS.createLabel]!(labelArgs)
    const update = await handlers[LINEAR_TOOLS.projectUpdate]!(updateArgs)
    const comment = await handlers[LINEAR_TOOLS.comment]!(commentArgs)
    const relation = await handlers[LINEAR_TOOLS.relateIssues]!(relationArgs)

    expect((label.structuredContent as { label: { id: string } }).label.id).toBe(labelId)
    expect((update.structuredContent as { projectUpdate: { id: string } }).projectUpdate.id).toBe(
      updateId,
    )
    expect((comment.structuredContent as { comment: { id: string } }).comment.id).toBe(commentId)
    expect((relation.structuredContent as { relation: { id: string } }).relation.id).toBe(
      relationId,
    )
    for (const result of [label, update, comment, relation]) {
      expect(result.isError).toBeUndefined()
      expect(JSON.stringify(result)).not.toContain(TOKEN)
    }
    for (const mutation of [
      'issueLabelCreate',
      'projectUpdateCreate',
      'commentCreate',
      'issueRelationCreate',
    ])
      expect(fake.calls.filter((call) => call.query.includes(mutation))).toHaveLength(0)
  })

  test('recovers an uncertain create by client id on a rewritten retry and consumes it once', async () => {
    const fake = fakeFetch({ failIssueCreateResponse: 'store' })
    const account = ownerAccount()
    const realFetch = fake.fetchImpl
    let failLookup = true
    const fetchImpl = async (url: string, init: RequestInit) => {
      const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as {
        query?: string
      }
      const query = body.query ?? ''

      if (failLookup && query.includes('LinearIssueById'))
        return new Response(JSON.stringify({ errors: [{ message: 'boom' }] }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        })

      return realFetch(url, init)
    }
    const firstHandlers = (
      await linearToolModuleFor(ctx(), deps(fake, account, { fetch: fetchImpl }))
    ).handlers(ctx())
    const args = {
      team: 'MEX',
      title: 'Criada com resposta incerta',
      description: 'Texto original',
    }
    const first = await firstHandlers[LINEAR_TOOLS.createIssue]!(args)

    expect(first.isError).toBe(true)
    expect((first.content[0] as { text: string }).text).toContain(
      'linear_uncertain: Linear may have created it; check before trying again.',
    )
    const creates = fake.calls.filter((call) => call.query.includes('issueCreate'))

    expect(creates).toHaveLength(1)
    const clientId = (creates[0]!.variables.input as { id: string }).id

    expect(fake.existing.issues.has(clientId)).toBe(true)
    failLookup = false
    const retryHandlers = (
      await linearToolModuleFor(ctx(), deps(fake, account, { fetch: fetchImpl }))
    ).handlers(ctx())
    const retry = await retryHandlers[LINEAR_TOOLS.createIssue]!({
      ...args,
      description: 'Texto reescrito no mesmo turno',
    })

    expect(retry.isError).toBeUndefined()
    const retryContent = retry.structuredContent as {
      issue: { id: string }
      alreadyCreated?: boolean
      warning?: string
    }

    expect(retryContent.issue.id).toBe('uuid-new')
    expect(retryContent.alreadyCreated).toBe(true)
    expect(retryContent.warning).toContain('not published')
    const oldOp = await linearItemLinks().findOne({
      teamId,
      kind: 'operation',
      opKey: `${account.id}:create_issue:team:MEX:${args.title}`,
    })

    expect(oldOp?.state).toBe('resolved')
    const nextCtx = ctx({ turnKey: 'turn-2' })
    const nextHandlers = (
      await linearToolModuleFor(nextCtx, deps(fake, account, { fetch: fetchImpl }))
    ).handlers(nextCtx)
    const next = await nextHandlers[LINEAR_TOOLS.createIssue]!({
      ...args,
      description: 'Texto reescrito no turno seguinte',
    })

    expect(next.isError).toBeUndefined()
    expect((next.structuredContent as { issue: { id: string } }).issue.id).toBe('uuid-new')
    expect((next.structuredContent as { alreadyCreated?: boolean }).alreadyCreated).toBeUndefined()
    expect(fake.calls.filter((call) => call.query.includes('issueCreate'))).toHaveLength(2)
  })

  test('returns linear_uncertain when an uncertain create cannot be found by client id', async () => {
    const fake = fakeFetch({ failIssueCreateResponse: 'drop' })
    const account = ownerAccount()
    const handlers = (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())
    const result = await handlers[LINEAR_TOOLS.createIssue]!({
      team: 'MEX',
      title: 'Criada sem confirmacao',
    })

    expect(result.isError).toBe(true)
    expect((result.content[0] as { text: string }).text).toContain(
      'linear_uncertain: Linear may have created it; check before trying again.',
    )
    expect(fake.calls.filter((call) => call.query.includes('issueCreate'))).toHaveLength(1)
  })

  test('resumes waiting when the active operation owner disappears', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    const args = { team: 'MEX', title: 'Dono sumiu no meio' }
    const opKey = `${account.id}:create_issue:team:MEX:Dono sumiu no meio`
    const clientId = '66666666-6666-4666-8666-666666666666'
    const now = Date.now()
    const inserted = await linearItemLinks().insertOne({
      _id: new ObjectId(),
      teamId,
      userId: ownerId,
      account: account.id,
      orgId: 'org-1',
      issueId: '',
      kind: 'operation',
      opKey,
      turnKey: 'turn-1',
      callNo: 1,
      argsHash: stableArgsHash(args),
      clientId,
      state: 'pending',
      partial: {},
      owner: 'outro-processo',
      leaseUntil: new Date(now + 10_000),
      createdAt: new Date(now),
      updatedAt: new Date(now),
      expiresAt: new Date(now + 86_400_000),
    })

    fake.existing.issues.set(clientId, {
      id: clientId,
      identifier: 'MEX-206',
      title: args.title,
      url: 'https://linear.app/exemplo/issue/MEX-206/dono-sumiu',
    })
    const handlers = (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())
    const started = Date.now()
    const pending = handlers[LINEAR_TOOLS.createIssue]!(args)

    await new Promise((resolve) => setTimeout(resolve, 60))
    await linearItemLinks().updateOne(
      { _id: inserted.insertedId },
      { $unset: { owner: '', leaseUntil: '' } },
    )
    const result = await pending

    expect(Date.now() - started).toBeLessThan(1500)
    expect(result.isError).toBeUndefined()
    expect((result.structuredContent as { issue: { id: string } }).issue.id).toBe(clientId)
    expect(fake.calls.filter((call) => call.query.includes('issueCreate'))).toHaveLength(0)
  })

  test('links a GitLab merge request with its number and project path', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    const handlers = (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())
    const linked = await handlers[LINEAR_TOOLS.linkPr]!({
      issue: 'MEX-123',
      url: 'https://gitlab.com/group/sub/projeto/-/merge_requests/42',
      title: 'MR 42',
    })

    expect(linked.isError).toBeUndefined()
    const call = fake.calls.find((entry) => entry.query.includes('LinearLinkGitLabMR'))

    expect(call?.variables).toMatchObject({
      issueId: 'uuid-1',
      url: 'https://gitlab.com/group/sub/projeto/-/merge_requests/42',
      title: 'MR 42',
      number: 42,
      projectPathWithNamespace: 'group/sub/projeto',
    })
    const link = await linearItemLinks().findOne({
      teamId,
      kind: 'pr',
      account: account.id,
      issueId: 'uuid-1',
      url: 'https://gitlab.com/group/sub/projeto/-/merge_requests/42',
    })

    expect(link?.provider).toBe('gitlab')
  })

  test('does not reuse an uncertain comment for a different body and posts B and C', async () => {
    const options: FakeOptions = { failCommentCreateResponse: 'store' }
    const fake = fakeFetch(options)
    const account = ownerAccount()
    const lookup = uncertainLookup(fake, 'LinearCommentById')
    const handlers = (
      await linearToolModuleFor(ctx(), deps(fake, account, { fetch: lookup.fetchImpl }))
    ).handlers(ctx())
    const first = await handlers[LINEAR_TOOLS.comment]!({ issue: 'MEX-123', body: 'Corpo A' })

    expect(first.isError).toBe(true)
    options.failCommentCreateResponse = undefined
    lookup.stop()
    const second = await handlers[LINEAR_TOOLS.comment]!({ issue: 'MEX-123', body: 'Corpo B' })

    expect(second.isError).toBeUndefined()
    expect(
      (second.structuredContent as { comment: { body: string }; alreadyCreated?: boolean }).comment
        .body,
    ).toBe('Corpo B')
    expect(
      (second.structuredContent as { comment: { body: string }; alreadyCreated?: boolean })
        .alreadyCreated,
    ).toBeUndefined()
    const third = await handlers[LINEAR_TOOLS.comment]!({ issue: 'MEX-123', body: 'Corpo C' })

    expect(third.isError).toBeUndefined()
    expect((third.structuredContent as { comment: { body: string } }).comment.body).toBe('Corpo C')
    expect(fake.calls.filter((call) => call.query.includes('commentCreate'))).toHaveLength(3)
    const ops = await linearItemLinks()
      .find({ teamId, kind: 'operation', opKey: `${account.id}:comment:issue:MEX-123` })
      .sort({ createdAt: 1 })
      .toArray()

    expect(ops.map((op) => op.state)).toEqual(['resolved', 'done', 'done'])
  })

  test('returns the uncertain comment unflagged when the same body is sent again', async () => {
    const options: FakeOptions = { failCommentCreateResponse: 'store' }
    const fake = fakeFetch(options)
    const account = ownerAccount()
    const lookup = uncertainLookup(fake, 'LinearCommentById')
    const handlers = (
      await linearToolModuleFor(ctx(), deps(fake, account, { fetch: lookup.fetchImpl }))
    ).handlers(ctx())
    const first = await handlers[LINEAR_TOOLS.comment]!({ issue: 'MEX-123', body: 'Corpo A' })

    expect(first.isError).toBe(true)
    options.failCommentCreateResponse = undefined
    lookup.stop()
    const again = await handlers[LINEAR_TOOLS.comment]!({ issue: 'MEX-123', body: 'Corpo A' })
    const content = again.structuredContent as {
      comment: { body: string }
      alreadyCreated?: boolean
      warning?: string
    }

    expect(again.isError).toBeUndefined()
    expect(content.comment.body).toBe('Corpo A')
    expect(content.alreadyCreated).toBeUndefined()
    expect(content.warning).toBeUndefined()
    expect(fake.calls.filter((call) => call.query.includes('commentCreate'))).toHaveLength(1)
  })

  test('does not reuse an uncertain project update for a different body', async () => {
    const options: FakeOptions = { failProjectUpdateCreateResponse: 'store' }
    const fake = fakeFetch(options)
    const account = ownerAccount()
    const lookup = uncertainLookup(fake, 'LinearProjectUpdateById')
    const handlers = (
      await linearToolModuleFor(ctx(), deps(fake, account, { fetch: lookup.fetchImpl }))
    ).handlers(ctx())
    const first = await handlers[LINEAR_TOOLS.projectUpdate]!({
      project: 'project-1',
      body: 'Avanço A',
    })

    expect(first.isError).toBe(true)
    options.failProjectUpdateCreateResponse = undefined
    lookup.stop()
    const second = await handlers[LINEAR_TOOLS.projectUpdate]!({
      project: 'project-1',
      body: 'Avanço B',
    })

    expect(second.isError).toBeUndefined()
    expect(
      (
        second.structuredContent as {
          projectUpdate: { body: string }
          alreadyCreated?: boolean
        }
      ).projectUpdate.body,
    ).toBe('Avanço B')
    expect(
      (
        second.structuredContent as {
          projectUpdate: { body: string }
          alreadyCreated?: boolean
        }
      ).alreadyCreated,
    ).toBeUndefined()
    expect(fake.calls.filter((call) => call.query.includes('projectUpdateCreate'))).toHaveLength(2)
    const ops = await linearItemLinks()
      .find({ teamId, kind: 'operation', opKey: `${account.id}:project_update:project:project-1` })
      .sort({ createdAt: 1 })
      .toArray()

    expect(ops.map((op) => op.state)).toEqual(['resolved', 'done'])
  })

  test('does not create a second issue after an uncertain title is rewritten', async () => {
    const options: FakeOptions = { failIssueCreateResponse: 'store' }
    const fake = fakeFetch(options)
    const account = ownerAccount()
    const lookup = uncertainLookup(fake, 'LinearIssueById')
    const handlers = (
      await linearToolModuleFor(ctx(), deps(fake, account, { fetch: lookup.fetchImpl }))
    ).handlers(ctx())
    const first = await handlers[LINEAR_TOOLS.createIssue]!({
      team: 'MEX',
      title: 'Corrigir login',
      description: 'Texto original',
    })

    expect(first.isError).toBe(true)
    options.failIssueCreateResponse = undefined
    lookup.stop()
    const second = await handlers[LINEAR_TOOLS.createIssue]!({
      team: 'MEX',
      title: 'Corrigir o login',
      description: 'Texto reescrito',
    })

    expect(second.isError).toBeUndefined()
    const secondContent = second.structuredContent as {
      issue: { title: string }
      alreadyCreated?: boolean
      warning?: string
    }

    expect(secondContent.alreadyCreated).toBe(true)
    expect(secondContent.warning).toContain('not published')
    expect(secondContent.issue.title).toBe('Corrigir login')
    expect(fake.calls.filter((call) => call.query.includes('issueCreate'))).toHaveLength(1)
    const oldOp = await linearItemLinks().findOne({
      teamId,
      kind: 'operation',
      opKey: `${account.id}:create_issue:team:MEX:Corrigir login`,
    })

    expect(oldOp?.state).toBe('resolved')
  })

  test('creates a rewritten issue after confirming the prior uncertain one does not exist', async () => {
    const options: FakeOptions = { failIssueCreateResponse: 'drop' }
    const fake = fakeFetch(options)
    const account = ownerAccount()
    const handlers = (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())
    const first = await handlers[LINEAR_TOOLS.createIssue]!({
      team: 'MEX',
      title: 'Corrigir login',
    })

    expect(first.isError).toBe(true)
    options.failIssueCreateResponse = undefined
    const second = await handlers[LINEAR_TOOLS.createIssue]!({
      team: 'MEX',
      title: 'Corrigir o login',
    })

    expect(second.isError).toBeUndefined()
    const content = second.structuredContent as {
      issue: { title: string }
      alreadyCreated?: boolean
    }

    expect(content.alreadyCreated).toBeUndefined()
    expect(content.issue.title).toBe('Corrigir o login')
    expect(fake.calls.filter((call) => call.query.includes('issueCreate'))).toHaveLength(2)
    const oldOp = await linearItemLinks().findOne({
      teamId,
      kind: 'operation',
      opKey: `${account.id}:create_issue:team:MEX:Corrigir login`,
    })

    expect(oldOp?.state).toBe('resolved')
  })

  test('does not create a second label after an uncertain name is rewritten', async () => {
    const options: FakeOptions = { failIssueLabelCreateResponse: 'store' }
    const fake = fakeFetch(options)
    const account = ownerAccount()
    const lookup = uncertainLookup(fake, 'LinearIssueLabelById')
    const handlers = (
      await linearToolModuleFor(ctx(), deps(fake, account, { fetch: lookup.fetchImpl }))
    ).handlers(ctx())
    const first = await handlers[LINEAR_TOOLS.createLabel]!({ team: 'MEX', name: 'Bug' })

    expect(first.isError).toBe(true)
    options.failIssueLabelCreateResponse = undefined
    lookup.stop()
    const second = await handlers[LINEAR_TOOLS.createLabel]!({
      team: 'MEX',
      name: 'Bug urgente',
    })

    expect(second.isError).toBeUndefined()
    const content = second.structuredContent as {
      label: { name: string }
      alreadyCreated?: boolean
      warning?: string
    }

    expect(content.alreadyCreated).toBe(true)
    expect(content.warning).toContain('not published')
    expect(content.label.name).toBe('Bug')
    expect(fake.calls.filter((call) => call.query.includes('issueLabelCreate'))).toHaveLength(1)
  })

  test('runs the edit tools and stores PR associations with explicit fields only', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    const handlers = (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())
    const updated = await handlers[LINEAR_TOOLS.updateIssue]!({
      issue: 'MEX-123',
      title: 'Alterada',
      priority: 1,
    })

    expect(updated.isError).toBeUndefined()
    const status = await handlers[LINEAR_TOOLS.setStatus]!({ issue: 'MEX-123', state: 'backlog' })

    expect(status.isError).toBeUndefined()
    const label = await handlers[LINEAR_TOOLS.setLabels]!({
      issue: 'MEX-123',
      add: ['urgente'],
      remove: ['bug'],
    })

    expect(label.isError).toBeUndefined()
    const cycle = await handlers[LINEAR_TOOLS.setCycleProject]!({
      issue: 'MEX-123',
      cycleId: null,
      projectId: 'project-1',
    })

    expect(cycle.isError).toBeUndefined()
    const relation = await handlers[LINEAR_TOOLS.relateIssues]!({
      issue: 'MEX-123',
      relatedIssue: 'MEX-124',
      relation: 'blocked_by',
    })

    expect(relation.isError).toBeUndefined()
    const relationCall = fake.calls.find((call) => call.query.includes('issueRelationCreate'))!
    const relationInput = relationCall.variables.input as {
      id?: string
      issueId: string
      relatedIssueId: string
      type: string
    }

    expect(relationInput.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
    )
    expect(relationInput).toMatchObject({
      issueId: 'uuid-1',
      relatedIssueId: 'uuid-1',
      type: 'blocks',
    })
    const linked = await handlers[LINEAR_TOOLS.linkPr]!({
      issue: 'MEX-123',
      url: 'https://github.com/acme/app/pull/7',
      title: 'PR 7',
    })

    expect(linked.isError).toBeUndefined()
    const prLink = await linearItemLinks().findOne({
      teamId,
      kind: 'pr',
      account: account.id,
      issueId: 'uuid-1',
      url: 'https://github.com/acme/app/pull/7',
    })

    expect(prLink?.attachmentId).toBeTruthy()
    for (const result of [updated, status, label, cycle, relation, linked]) {
      expect(JSON.stringify(result)).not.toContain(TOKEN)
      expect(JSON.stringify(result)).not.toContain('envelope')
    }
  })

  test('links a conversation both ways with the internal app URL, resumes a partial retry and stores the attachment id', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()
    const handlers = (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())

    await seedConversation({ archivedAt: new Date() })
    const first = await handlers[LINEAR_TOOLS.linkConversation]!({ issue: 'MEX-123' })

    expect(first.isError).toBe(true)
    await seedConversation()
    const second = await handlers[LINEAR_TOOLS.linkConversation]!({ issue: 'MEX-123' })

    expect(second.isError).toBeUndefined()
    const attachmentCalls = fake.calls.filter((call) => call.query.includes('attachmentLinkURL'))

    expect(attachmentCalls).toHaveLength(1)
    expect(attachmentCalls[0]!.variables.url).toBe(
      'https://web.mexerica.app/teams/' + teamId + '/agent/' + sessionId,
    )
    expect(attachmentCalls[0]!.variables.url).not.toContain('share')
    const conversation = await agentConversations().findOne({ sessionId, teamId })

    expect(conversation?.linkedResources?.[0]).toMatchObject({
      provider: 'linear',
      integrationId: 'org-1',
      resourceId: 'uuid-1',
    })
    const link = await findConversationItemLink({
      teamId,
      sessionId,
      orgId: 'org-1',
      issueId: 'uuid-1',
    })

    expect(link?.attachmentId).toBeTruthy()
    const again = await handlers[LINEAR_TOOLS.linkConversation]!({ issue: 'MEX-123' })

    expect(again.isError).toBeUndefined()
    expect(fake.calls.filter((call) => call.query.includes('attachmentLinkURL'))).toHaveLength(1)
    expect(JSON.stringify(second)).not.toContain(TOKEN)
  })

  test('an issue linked with the own account goes to the team one only when that account is named', async () => {
    const fake = fakeFetch()
    const own = ownerAccount()
    const team = ownerAccount('workspace')
    const link = async (account: LinearAccessAccount, args: Record<string, unknown>) =>
      (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())[
        LINEAR_TOOLS.linkConversation
      ]!({ issue: 'MEX-123', ...args })
    const stored = () =>
      findConversationItemLink({ teamId, sessionId, orgId: 'org-1', issueId: 'uuid-1' })

    expect((await link(own, {})).isError).toBeUndefined()
    const refused = await link(team, {})

    expect(refused.isError).toBe(true)
    expect(JSON.stringify(refused)).toContain(team.id)
    expect((await stored())?.account).toBe(own.id)
    expect((await link(team, { accountId: team.id })).isError).toBeUndefined()
    expect((await stored())?.account).toBe(team.id)
  })

  test('a workspace account write without a verified actor does not reach Linear', async () => {
    const fake = fakeFetch()
    const account = ownerAccount('workspace')
    const handlers = (
      await linearToolModuleFor(ctx(), deps(fake, account, { actorVerified: async () => false }))
    ).handlers(ctx())
    const blocked = await handlers[LINEAR_TOOLS.createIssue]!({ team: 'MEX', title: 'Bloqueada' })

    expect(blocked.isError).toBe(true)
    expect((blocked.content[0] as { text: string }).text).toContain('linear_not_allowed')
    const edit = await handlers[LINEAR_TOOLS.updateIssue]!({ issue: 'MEX-123', title: 'Bloqueada' })

    expect(edit.isError).toBe(true)
    expect((edit.content[0] as { text: string }).text).toContain('linear_not_allowed')
    expect(fake.calls).toHaveLength(0)
    const direct = (
      await linearToolModuleFor(ctx(), deps(fake, account, { actorVerified: async () => true }))
    ).handlers(ctx())
    const allowed = await direct[LINEAR_TOOLS.comment]!({ issue: 'MEX-123', body: 'Ok' })

    expect(allowed.isError).toBeUndefined()
  })

  test('enforces 300 calls per hour per account in MongoDB', async () => {
    const accountId = 'key:cccccccccccccccccccccccc'
    const now = Date.UTC(2026, 11, 19, 12, 0, 0)

    for (let i = 0; i < 300; i++)
      await consumeLinearToolCall({ teamId, sessionId, turnKey: `turn-${i}` }, accountId, now)
    await expect(
      consumeLinearToolCall({ teamId, sessionId, turnKey: 'turn-301' }, accountId, now),
    ).rejects.toMatchObject({ code: 'linear_rate_limited' })
  })

  test('resolves a native session resource by organization and issue UUID and stores no credential', async () => {
    const fake = fakeFetch()
    const account = ownerAccount()

    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Equipe',
      avatarUrl: '',
      ownerID: new ObjectId(ownerId),
      contactEmails: [],
      members: [{ userId: new ObjectId(ownerId), role: 'EDITOR', joinedAt: new Date() }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    const bindingId = new ObjectId()

    await teamByosBindings().insertOne({
      _id: new ObjectId(teamId),
      linearWorkspaces: [
        {
          id: bindingId,
          label: 'Time',
          workspaceId: 'org-1',
          workspaceName: 'Org Exemplo',
          organizationUrlKey: 'exemplo',
          accountId: 'ana',
          accountName: 'Ana',
          scope: 'read,write',
          encryptedAccessToken: encryptLinearSecret(TOKEN),
          encryptedRefreshToken: null,
          accessTokenExpiresAt: new Date(Date.now() + 3600_000),
          createdAt: new Date(),
          access: {
            memberAllowList: ['*'],
            ownerUserId: ownerId,
            updatedAt: new Date(),
            updatedBy: ownerId,
          },
        },
      ],
    } as never)
    const connectionId = new ObjectId()
    const envelope = sealKey(TOKEN, tokenContext({ _id: connectionId }))

    await linearKeys().insertOne({
      _id: connectionId,
      teamId,
      userId: ownerId,
      membership: 0,
      linearUser: 'ana',
      linearName: 'Ana',
      organizationId: 'org-1',
      organizationName: 'Org Exemplo',
      organizationUrlKey: 'exemplo',
      name: 'Linear',
      token: envelope,
      tokenTail: '3456',
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    await agentConversations().updateOne(
      { sessionId, teamId },
      {
        $set: {
          credentialAccess: {
            personalCredentialIds: [],
            linearWorkspaceIds: [],
          } as never,
        },
      },
    )
    const conversation = (await agentConversations().findOne({ sessionId, teamId }))!

    await expect(
      resolveNativeLinearResource(
        conversation,
        ownerId,
        { provider: 'linear', workspaceId: 'org-1', issueId: 'MEX-123' },
        {},
        { fetch: fake.fetchImpl },
      ),
    ).rejects.toMatchObject({ code: 'credential_not_selected' })
    await agentConversations().updateOne(
      { sessionId, teamId },
      {
        $set: {
          credentialAccess: {
            personalCredentialIds: [],
            linearWorkspaceIds: [bindingId.toHexString()],
          } as never,
        },
      },
    )
    const resolved = await resolveNativeLinearResource(
      conversation,
      ownerId,
      { provider: 'linear', workspaceId: 'org-1', issueId: 'MEX-123' },
      {},
      { fetch: fake.fetchImpl },
    )

    expect(resolved).toEqual({
      provider: 'linear',
      integrationId: 'org-1',
      resourceId: 'uuid-1',
      title: 'MEX-123 Issue existente',
      url: 'https://linear.app/exemplo/issue/MEX-123/issue-existente',
      state: 'Em andamento',
      stateType: 'started',
    })
    const handlers = (await linearToolModuleFor(ctx(), deps(fake, account))).handlers(ctx())

    await handlers[LINEAR_TOOLS.linkConversation]!({ issue: 'MEX-123' })

    expect(
      await nativeLinearResourceAllowed(conversation, {
        provider: 'linear',
        integrationId: 'org-1',
        resourceId: 'uuid-1',
      }),
    ).toBe(true)
    const originalFetch = globalThis.fetch

    globalThis.fetch = ((url: string, init: RequestInit) =>
      fake.fetchImpl(url, init)) as typeof fetch
    try {
      const resolvedThroughOrigin = await resolveResource(conversation, ownerId, {
        provider: 'linear',
        workspaceId: 'org-1',
        issueId: 'MEX-123',
      })

      expect(resolvedThroughOrigin).toMatchObject({
        provider: 'linear',
        integrationId: 'org-1',
        resourceId: 'uuid-1',
        title: 'MEX-123 Issue existente',
      })
    } finally {
      globalThis.fetch = originalFetch
    }
    expect(
      await resourceCredentialAllowed(
        conversation,
        { provider: 'linear', integrationId: 'org-1' },
        ownerId,
      ),
    ).toBe(true)
    expect(
      await nativeLinearResourceAllowed(conversation, {
        provider: 'linear',
        integrationId: 'org-1',
        resourceId: 'other',
      }),
    ).toBe(false)
  })
})
