import { describe, expect, test } from 'bun:test'

import { redactSignedTokens } from '@/lib/claude-code-preview/mcp-token'
import { redactTokenShapes } from '@/lib/secrets/scan'
import { streamAgentRunResponse } from '@/routes/agent/run-stream'

import { livePostDraft, maskedSoFar } from './draft'
import { postDraftReader } from './reader'
import { postDraftUpdate } from './update'

import type { getConversationBySessionId } from '@/lib/agent/db'
import type { AgentRun } from '@/routes/agent/types'

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
// Put together here, so no scanner takes a made-up key for a real one.
const GITHUB = ['ghp', 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'].join('_')
const KEY_BLOCK = [
  ['-----BEGIN PRIVATE', 'KEY-----'].join(' '),
  'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7VJTUt9Us8cKj',
  'MzEfYyjiWA4R4/M2bS1GB4t7NXp98C3SC6dVMvDuictGeurT8jNbvJZHtCSuYEvu',
  ['-----END PRIVATE', 'KEY-----'].join(' '),
].join('\n')
const AWS = ['aws_secret_access_key', 'wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEYab'].join(' = ')
const BEARER = ['Bearer', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'].join(' ')

const chat = {
  sessionId: 'chat',
  teamId: 'team',
  userId: 'owner',
  kind: 'channel',
  agentSessionIds: ['bot'],
  botChat: true,
}

function setUp({ actor = 'owner', channelIds = ['chat'], row = {} as object, slow = 0 } = {}) {
  const run = { channelIds, subscribers: new Set(), frames: [], done: false } as unknown as AgentRun
  const seen: string[] = []
  const read = postDraftReader()

  run.subscribers.add({
    poke: () => {
      const event = read(run.postDraft)

      if (event) seen.push(event)
    },
  } as never)
  const draft = livePostDraft(
    { sessionId: 'bot', teamId: 'team', userId: 'owner', actorUserId: actor, run: () => run },
    (async () => {
      await pause(slow)

      return { ...chat, ...row }
    }) as unknown as typeof getConversationBySessionId,
  )
  const write = (at: number, text: string, done?: true, id = 'call') =>
    draft.write({ kind: 'post-draft', toolCallId: id, channelId: 'chat', at, text, done })

  return { run, seen, draft, write }
}
const events = (seen: string[]) =>
  seen.map((event) => JSON.parse(event.slice(6)) as { text?: string; from?: number; end?: string })

describe('what a draft shows', () => {
  test('no part of a key that the stored post hides, wherever the text stands', async () => {
    for (const secret of [GITHUB, KEY_BLOCK, AWS, BEARER]) {
      const post = `Aqui está:\n${secret}\ne mais nada.`
      const stored = await redactTokenShapes(redactSignedTokens(post))

      expect(stored).not.toContain(secret)
      for (let end = 1; end <= post.length; end += 1) {
        const shown = await maskedSoFar(post.slice(0, end))

        expect([end, stored.startsWith(shown.trimEnd()) || shown]).toEqual([end, true])
      }
      expect(await maskedSoFar(post, true)).toBe(stored)
    }
  })
})

describe('who sees a draft', () => {
  test('the owner, in their own chat with the Bot', async () => {
    const { seen, write, run } = setUp()

    write(0, 'Olá, tudo ')
    await pause(20)
    expect(events(seen)).toMatchObject([{ from: 0, text: 'Olá, tudo ' }])
    expect(run.frames).toEqual([])
  })

  test.each([
    ['someone else started the turn', { actor: 'guest' }],
    ['another chat woke the Bot', { channelIds: ['other'] }],
    ['a group', { row: { agentSessionIds: ['bot', 'bot-2'], botChat: false } }],
    ['someone else owns the chat', { row: { userId: 'guest' } }],
    ['an outside chat', { row: { external: { provider: 'whatsapp' } } }],
    ['an archived chat', { row: { archivedAt: new Date() } }],
    ['another team', { row: { teamId: 'team-2' } }],
  ])('nobody when %s, not even while that is being checked', async (_, options) => {
    const { seen, write, draft } = setUp({ ...options, slow: 20 })

    write(0, 'Olá, ')
    write(5, 'tudo ')
    await pause(60)
    write(10, 'bem ', true)
    await pause(20)
    draft.end()
    expect(seen).toEqual([])
  })
})

describe('how a draft ends', () => {
  const tool = (status: string, id = 'call') =>
    ({ kind: 'tool', toolCallId: id, status, acpCall: { started: status === 'pending' } }) as never

  test.each([
    ['posted', (d: ReturnType<typeof livePostDraft>) => d.tool(tool('completed'))],
    ['dropped', (d: ReturnType<typeof livePostDraft>) => d.tool(tool('failed'))],
    ['dropped', (d: ReturnType<typeof livePostDraft>) => d.leftOff()],
    ['dropped', (d: ReturnType<typeof livePostDraft>) => d.end()],
    ['dropped', (d: ReturnType<typeof livePostDraft>) => d.tool(tool('pending', 'next'))],
  ])('%s', async (end, act) => {
    const { seen, write, draft, run } = setUp()

    write(0, 'Olá, tudo ')
    await pause(20)
    act(draft)
    await pause(200)
    expect(events(seen).at(-1)?.end).toBe(end)
    expect(run.postDraft?.text).toBe('')
  })

  test('a whole post outlives the next one the Bot starts', async () => {
    const { seen, write } = setUp()

    write(0, 'Um.', true)
    await pause(20)
    write(0, 'Dois ', undefined, 'next')
    await pause(20)
    expect(events(seen).map((event) => event.end ?? event.text)).toEqual(['Um.', 'posted', 'Dois '])
  })

  test('a lost piece takes it away', async () => {
    const { seen, write } = setUp()

    write(0, 'Olá, tudo ')
    await pause(20)
    write(40, 'fim ')
    expect(events(seen).at(-1)?.end).toBe('dropped')
  })
})

test('only a reader that asked receives a draft, and one that comes back receives it whole', async () => {
  const { run, write, draft } = setUp()
  const body = async (asked: boolean) => {
    const response = streamAgentRunResponse(run, Number.MAX_SAFE_INTEGER, asked)

    return response.text()
  }

  write(0, 'Olá, tudo ')
  await pause(20)
  const [asked, older] = [body(true), body(false)]

  await pause(20)
  draft.end()
  run.done = true
  for (const subscriber of run.subscribers) subscriber.poke()
  expect(await asked).toContain('"from":0,"text":"Olá, tudo "')
  expect(await older).not.toContain('post-draft')
})

test('any other tool update is not a draft', () => {
  expect(postDraftUpdate('call', { _meta: { claudeCode: {} } })).toBeNull()
  expect(postDraftUpdate('call', { _meta: { 'ai.mexerica/postDraft': { at: 0 } } })).toBeNull()
})
