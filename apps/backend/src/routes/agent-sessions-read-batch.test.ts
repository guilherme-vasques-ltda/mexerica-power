import { afterEach, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { sessionResourceToolModule } from '@/lib/claude-code-preview/preview-tools/session-resources'
import { useDb } from '@/lib/test/doubles/db'
import { usePreviewTools } from '@/lib/test/doubles/preview-tools'
import { agentSessions } from '@/routes/agent-sessions'

const binary = process.env.MEXERICA_READ_BATCH_TEST_BINARY
const userId = '64b000000000000000000061'
const teamId = '64b000000000000000000062'
const sessionId = 'read-batch-fixture'
const turnKey = 'fixture-owner-turn'
const title = '[vault:READ_BATCH_FIXTURE]'
const resourceId = 'fixture-resource-id'
const batch = 'run_batch_script'
const read = 'list_session_resources'
const args = {
  queries: [
    { tool: read, provider: 'github' },
    { tool: read, provider: 'linear' },
  ],
}
const initial = { grant: config.readBatchTest, localStack: config.localStack }

const state = {
  runtime: 'claude-code',
  active: turnKey,
  member: true,
  external: false,
  revoked: false,
  reads: 0,
  links: 1,
  normalized: false,
  boundedLinks: 0,
  afterRead: (_signal?: AbortSignal): Promise<void> | void => undefined,
}
const originalState = { ...state }

beforeEach(() => {
  Object.assign(state, originalState)
  config.readBatchTest = binary ? { binary, userId, teamId, sessionId, turnKey } : undefined
  config.localStack = true
})

afterEach(() => {
  config.readBatchTest = initial.grant
  config.localStack = initial.localStack
})

const owner = new ObjectId(userId)
const team = new ObjectId(teamId)
const conversationId = new ObjectId('64b000000000000000000065')
const fixtureResource = { id: resourceId, provider: 'github', title }

useDb({
  db: () => ({
    collection: (name: string) => ({
      async findOne(filter: { sessionId?: string; userId?: string; _id?: ObjectId }) {
        if (name === 'agent_conversations') {
          if (filter.sessionId !== sessionId || (filter.userId && filter.userId !== userId))
            return null

          return {
            _id: conversationId,
            userId,
            teamId,
            sessionId,
            agentRuntime: state.runtime,
            claudeCodePreviewContext: {
              activeTurnKey: state.active,
              activeTurnHuman: true,
              activeTurnOrigin: 'user',
            },
            ...(state.normalized
              ? { resourceLinkRevision: 1 }
              : { linkedResources: Array.from({ length: state.links }, () => fixtureResource) }),
          }
        }
        if (name === 'teams' && state.member && filter._id?.equals(team)) {
          return {
            _id: team,
            name: 'Fixture team',
            ownerID: owner,
            members: [{ userId: owner, role: 'EDITOR' }],
            createdAt: new Date(0),
          }
        }
        if (name === 'mexerica_mcp_external_reads' && state.external)
          return { turnId: turnKey, revision: 'fixture-read-mark' }

        return null
      },
      async countDocuments() {
        return name === 'revoked_conversation_tokens' && state.revoked ? 1 : 0
      },
      find(_filter: unknown, options?: { signal?: AbortSignal }) {
        return {
          async toArray() {
            if (name === 'slack_agent_threads') {
              state.reads++
              await state.afterRead(options?.signal)
            }

            return []
          },
          sort() {
            return {
              async *[Symbol.asyncIterator]() {
                if (name !== 'agent_resource_links') return
                for (let i = 0; i < state.links; i++) {
                  options?.signal?.throwIfAborted()
                  if (options?.signal) state.boundedLinks++
                  yield {
                    conversationId,
                    resource: { ...fixtureResource, key: `fixture-${String(i)}` },
                  }
                }
              },
            }
          },
        }
      },
    }),
  }),
})
usePreviewTools({ previewToolModules: async () => [sessionResourceToolModule()] })

async function rpc(
  method: string,
  params?: unknown,
  overrides?: Partial<Parameters<typeof mintPreviewMcpToken>[0]>,
  signal?: AbortSignal,
) {
  const token = await mintPreviewMcpToken({
    userId,
    sessionId,
    teamId,
    turnKey,
    turnOrigin: 'user',
    humanTurn: true,
    apiOrigin: 'https://example.test',
    ...overrides,
  })
  const response = await agentSessions.request(`/${sessionId}/teams/${teamId}/mcp-tools`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal,
  })

  return {
    status: response.status,
    contentType: response.headers.get('Content-Type'),
    body: (await response.json()) as {
      result?: {
        tools?: { name: string }[]
        structuredContent?: unknown
        isError?: boolean
      }
    },
  }
}

const call = (arguments_: unknown = args, signal?: AbortSignal) =>
  rpc('tools/call', { name: batch, arguments: arguments_ }, undefined, signal)
const list = async (overrides?: Parameters<typeof rpc>[2]) =>
  (await rpc('tools/list', undefined, overrides)).body.result?.tools?.map(({ name }) => name)

test('a disabled pilot preserves the native resource list and its response', async () => {
  config.readBatchTest = undefined

  expect(await list()).not.toContain(batch)
  const normal = await rpc('tools/call', {
    name: read,
    arguments: { label: 'List existing links' },
  })

  expect(normal.body.result?.structuredContent).toMatchObject({ resources: [{ id: resourceId }] })
  expect((await call()).body.result?.isError).toBe(true)
  expect(state.reads).toBe(1)
})

test.skipIf(!binary)('only a matching signed human turn sees a ready worker', async () => {
  expect(await list()).toContain(batch)
  expect(await list({ humanTurn: false })).not.toContain(batch)
  expect(await list({ actor: 'fixture-delegation' })).not.toContain(batch)
  expect(await list({ coordinationOnly: true })).not.toContain(batch)
  expect((await rpc('tools/list', undefined, { sessionId: 'other-fixture' })).status).toBe(403)
  expect((await rpc('tools/list', undefined, { teamId: '64b000000000000000000063' })).status).toBe(
    403,
  )
  expect((await rpc('tools/list', undefined, { userId: '64b000000000000000000064' })).status).toBe(
    403,
  )

  state.external = true
  expect(await list()).not.toContain(batch)
  state.external = false
  state.runtime = 'antigravity'
  expect(await list()).not.toContain(batch)
  state.runtime = 'claude-code'
  config.readBatchTest = {
    binary: '/fixture/missing-read-worker',
    teamId,
    userId,
    sessionId,
    turnKey,
  }
  expect(await list()).not.toContain(batch)
  expect((await call()).body.result?.isError).toBe(true)
  expect(state.reads).toBe(0)
})

test.skipIf(!binary)(
  'accepts only the allowed query and releases one final count once',
  async () => {
    const rejected = await call({
      queries: [{ tool: 'unlink_session_resource', provider: 'github' }],
    })

    expect(rejected.body.result?.isError).toBe(true)
    const unsignedHumanTurn = await rpc(
      'tools/call',
      { name: batch, arguments: args },
      { humanTurn: false },
    )

    expect(unsignedHumanTurn.body.result?.isError).toBe(true)
    expect(state.reads).toBe(0)
    const result = await call()
    const body = JSON.stringify(result.body)

    expect(result.status).toBe(200)
    expect(result.contentType).toContain('application/json')
    expect(result.body.result?.structuredContent).toEqual({ total: 1, reads: 2 })
    expect(body).not.toContain(title)
    expect(body).not.toContain(resourceId)
    expect(state.reads).toBe(2)
    expect((await call()).body.result?.isError).toBe(true)
    expect(state.reads).toBe(2)
  },
)

test.skipIf(!binary)('a grant admits only one in-flight batch', async () => {
  const started = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()

  state.afterRead = async () => {
    started.resolve()
    await resume.promise
  }
  const first = call()

  try {
    await Promise.race([
      started.promise,
      first.then(() => {
        throw new Error('No read started')
      }),
    ])
    expect((await call()).body.result?.isError).toBe(true)
    expect(await list()).not.toContain(batch)
    expect(state.reads).toBe(1)
  } finally {
    resume.resolve()
  }
  expect((await first).body.result?.structuredContent).toEqual({ total: 1, reads: 2 })
})

test.skipIf(!binary)(
  'refuses an oversized linked-resource set without partial output',
  async () => {
    state.links = 1001
    const result = await call()

    expect(result.body.result?.isError).toBe(true)
    expect(result.body.result?.structuredContent).toBeUndefined()
    expect(state.reads).toBe(0)
  },
)

test.skipIf(!binary)(
  'bounds normalized linked-resource cursor reads as well as embedded links',
  async () => {
    state.normalized = true
    state.links = 1002
    const result = await call()

    expect(result.body.result?.isError).toBe(true)
    expect(result.body.result?.structuredContent).toBeUndefined()
    expect(state.reads).toBe(0)
    expect(state.boundedLinks).toBe(1001)
  },
)

for (const [reason, removeAccess] of [
  [
    'the turn was replaced',
    () => {
      state.active = 'next-fixture-turn'
    },
  ],
  [
    'the token was revoked',
    () => {
      state.revoked = true
    },
  ],
  [
    'the owner lost team membership',
    () => {
      state.member = false
    },
  ],
] as const) {
  test.skipIf(!binary)(`drops a partial count when ${reason}`, async () => {
    state.afterRead = () => {
      removeAccess()
    }
    const reply = await call()

    expect(reply.body.result?.isError).toBe(true)
    expect(reply.body.result?.structuredContent).toBeUndefined()
    expect(state.reads).toBe(1)
  })
}

test.skipIf(!binary)('propagates request cancellation to the pending native read', async () => {
  const controller = new AbortController()
  let cancelled = false

  state.afterRead = async (signal) => {
    if (!signal) throw new Error('Missing read signal')
    await new Promise<void>((resolve) => {
      signal.addEventListener(
        'abort',
        () => {
          cancelled = true
          resolve()
        },
        { once: true },
      )
      controller.abort()
    })
  }
  const reply = await call(args, controller.signal)

  expect(cancelled).toBe(true)
  expect(reply.body.result?.isError).toBe(true)
  expect(reply.body.result?.structuredContent).toBeUndefined()
  expect(state.reads).toBe(1)
})
