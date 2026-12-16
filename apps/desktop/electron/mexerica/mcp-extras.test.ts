import assert from 'node:assert/strict'
import { beforeEach, mock, test } from 'node:test'

const openedUrls: string[] = []
const calls: { method: string; route: string; body?: unknown; opts?: unknown }[] = []
let reply: unknown

mock.module('electron', {
  namedExports: {
    shell: {
      openExternal: async (href: string) => {
        openedUrls.push(href)
      },
    },
  },
})

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (method: string, route: string, body?: unknown, opts?: unknown) => {
      calls.push({ method, route, body, opts })

      return reply
    },
  },
})

const {
  getMcpPrompt,
  listMcpElicitations,
  listMcpPrompts,
  openElicitationHttpsUrl,
  respondMcpElicitation,
} = await import('./mcp-extras.ts')

const TEAM = 'a'.repeat(24)
const SERVER = 'b'.repeat(24)

beforeEach(() => {
  openedUrls.length = 0
  calls.length = 0
  reply = undefined
})

test('openElicitationHttpsUrl allows https only and refuses http, javascript, file, and credentials', async () => {
  await openElicitationHttpsUrl('https://github.com/login/oauth')
  assert.deepEqual(openedUrls, ['https://github.com/login/oauth'])

  for (const bad of [
    'http://github.com/login',
    ['java', 'script:alert(1)'].join(''),
    'file:///etc/passwd',
    'https://user:pass@github.com/login',
    'data:text/plain,hi',
  ]) {
    await assert.rejects(() => openElicitationHttpsUrl(bad), /https:/)
  }
  assert.equal(openedUrls.length, 1)
})

test('listMcpElicitations, respondMcpElicitation, listMcpPrompts, and getMcpPrompt hit exact scoped routes', async () => {
  reply = { version: 1, items: [] }
  await listMcpElicitations('chat:1', TEAM)
  assert.equal(calls[0]?.route, `/agent/conversations/chat%3A1/mcp-elicitations?teamId=${TEAM}`)

  reply = { ok: true, id: 'elic-1', action: 'accept', status: 'accepted' }
  await respondMcpElicitation('chat:1', TEAM, 'elic-1', { action: 'accept', content: { a: '1' } })
  assert.equal(
    calls[1]?.route,
    `/agent/conversations/chat%3A1/mcp-elicitations/elic-1/respond?teamId=${TEAM}`,
  )
  assert.deepEqual(calls[1]?.opts, { retry: false, noRedirect: true, timeoutMs: 30_000 })

  reply = { version: 1, prompts: [], warnings: [] }
  await listMcpPrompts('chat:1', TEAM)
  assert.equal(calls[2]?.route, `/agent/conversations/chat%3A1/mcp-prompts?teamId=${TEAM}`)

  reply = { version: 1, text: 'Prompt body', omitted: 0, truncated: false }
  const expanded = await getMcpPrompt('chat:1', TEAM, SERVER, 'review-pr', { pr: '12' })

  assert.equal(expanded.text, 'Prompt body')
  assert.equal(
    calls[3]?.route,
    `/agent/conversations/chat%3A1/mcp-prompts/${SERVER}/review-pr?teamId=${TEAM}`,
  )
})
