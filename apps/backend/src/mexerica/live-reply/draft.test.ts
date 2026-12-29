import { describe, expect, spyOn, test } from 'bun:test'

import { streamAgentRunResponse } from '@/routes/agent/run-stream'

import { livePostDraft } from './draft'
import { postDraftReader } from './reader'
import { postDraftUpdate } from './update'

import type { AgentRun } from '@/routes/agent/types'

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const chat = {
  sessionId: 'chat',
  teamId: 'team',
  userId: 'owner',
  kind: 'channel',
  agentSessionIds: ['bot'],
}

function setUp({
  actor = 'owner',
  channelIds = ['chat'],
  row = {} as object,
  member = {} as object | null,
  slow = 0,
  asked = true,
} = {}) {
  const run = {
    channelIds,
    subscribers: new Set(),
    frames: [],
    done: false,
    ...(asked && { postDrafts: new Map() }),
  } as unknown as AgentRun
  const seen: string[] = []
  const read = postDraftReader()
  // What the chat and the membership read as from now on.
  const now: { row?: object; member?: null } = {}
  let reads = 0

  run.subscribers.add({
    poke: () => seen.push(...read(run.postDrafts).split('\n\n').slice(0, -1)),
  } as never)
  const draft = livePostDraft(
    { sessionId: 'bot', teamId: 'team', userId: 'owner', actorUserId: actor, run: () => run },
    {
      chatOf: async () => {
        reads += 1
        await pause(slow)

        return { ...chat, ...row, ...now.row }
      },
      membershipOf: async () => ('member' in now ? now.member : member),
    } as unknown as Parameters<typeof livePostDraft>[1],
  )
  const write = (at: number, text: string, done?: true, id = 'call') =>
    draft.write({ kind: 'post-draft', toolCallId: id, channelId: 'chat', at, text, done })

  return { run, seen, draft, write, now, reads: () => reads }
}
const events = (seen: string[]) =>
  seen.map(
    (event) =>
      JSON.parse(event.slice(6)) as {
        id: string
        text?: string
        from?: number
        whole?: true
        end?: string
      },
  )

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
    ['a group', { row: { agentSessionIds: ['bot', 'bot-2'] } }],
    ['someone else owns the chat', { row: { userId: 'guest' } }],
    ['an outside chat', { row: { external: { provider: 'whatsapp' } } }],
    ['an archived chat', { row: { archivedAt: new Date() } }],
    ['another team', { row: { teamId: 'team-2' } }],
    ['a topic someone else can read', { row: { participantIds: ['owner', 'guest'] } }],
    ['a group with one Bot', { row: { group: true } }],
    ['an outside room', { row: { externalBotPrivateRoom: { bot: 'bot' } } }],
    ['the owner left the team', { member: null }],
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

  test.each([
    ['the chat was archived', { row: { archivedAt: new Date() } }],
    ['someone was added to it', { row: { agentSessionIds: ['bot', 'bot-2'] } }],
    ['the owner was taken out of the team', { member: null }],
  ])('nobody any longer once %s', async (_, change) => {
    const { seen, write, now } = setUp()

    write(0, 'Olá, ')
    await pause(20)
    Object.assign(now, change)
    await pause(2_000)
    write(5, 'segredo ')
    await pause(200)
    write(13, 'mais ')
    await pause(200)
    expect(events(seen).map((event) => event.end ?? event.text)).toEqual(['Olá, ', 'dropped'])
  })

  test('nobody with the server switch off', async () => {
    process.env.MEXERICA_LIVE_REPLY = 'false'
    try {
      const { seen, write } = setUp()

      write(0, 'Olá, ')
      await pause(20)
      expect(seen).toEqual([])
    } finally {
      delete process.env.MEXERICA_LIVE_REPLY
    }
  })

  test('with no reader that asked, nothing is read or kept', async () => {
    const { run, write, draft, reads } = setUp({ asked: false })

    write(0, 'Olá, ')
    write(5, 'tudo ', true)
    await pause(20)
    draft.end()
    expect(reads()).toBe(0)
    expect(run.postDrafts).toBeUndefined()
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
    expect(run.postDrafts?.get('call')?.text).toBe('')
  })

  test('a whole post waits for its own result, also while the Bot writes the next one', async () => {
    const { seen, write, draft } = setUp()

    write(0, 'Um.', true)
    await pause(20)
    write(0, 'Dois ', undefined, 'next')
    await pause(20)
    draft.leftOff()
    draft.tool(tool('failed'))
    const said = events(seen).map((event) => [event.id, event.end ?? event.text, event.whole])

    expect(said).toEqual([
      ['call', 'Um.', true],
      ['next', 'Dois ', undefined],
      ['next', 'dropped', undefined],
      ['call', 'dropped', undefined],
    ])
  })

  test('a whole post whose result never came is left for its reader to look up', async () => {
    const { seen, write, draft } = setUp()

    write(0, 'Um.', true)
    await pause(20)
    draft.end()
    expect(events(seen).at(-1)?.end).toBe('posted')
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
  const logged: string[] = []
  const keep = (line: unknown[]) => {
    logged.push(line.join(' '))
  }
  const said = spyOn(console, 'log').mockImplementation((...line) => keep(line))
  const errors = spyOn(console, 'error').mockImplementation((...line) => keep(line))
  const body = (asked: boolean) =>
    streamAgentRunResponse(run, Number.MAX_SAFE_INTEGER, asked).text()

  write(0, 'Olá, tudo ')
  await pause(20)
  const [asked, older] = [body(true), body(false)]

  await pause(20)
  draft.end()
  run.done = true
  for (const subscriber of run.subscribers) subscriber.poke()
  expect(await asked).toContain('"from":0,"text":"Olá, tudo "')
  expect(await older).not.toContain('post-draft')
  // What is replayed, kept in Redis and written to the logs carries no word of it.
  said.mockRestore()
  errors.mockRestore()
  expect(run.frames).toEqual([])
  expect(logged.length).toBeGreaterThan(0)
  expect(logged.join('\n')).not.toContain('tudo')
})

test('a reader that comes only once the text is whole still sees it', async () => {
  const { run, seen, write, draft } = setUp({ asked: false })

  write(0, 'Olá, ')
  write(5, 'tudo ', true)
  await pause(20)
  run.postDrafts = new Map()
  await pause(200)
  expect(events(seen)).toMatchObject([{ from: 0, text: 'Olá, tudo ', whole: true }])
  draft.end()
})

test('a reader that comes back after the post went out still learns that it did', async () => {
  const { run, write, draft } = setUp()

  write(0, 'Olá', true)
  await pause(20)
  draft.tool({ kind: 'tool', toolCallId: 'call', status: 'completed' } as never)
  expect(postDraftReader()(run.postDrafts)).toContain('"end":"posted"')
})

test('any other tool update is not a draft', () => {
  expect(postDraftUpdate('call', { _meta: { claudeCode: {} } })).toBeNull()
  expect(postDraftUpdate('call', { _meta: { 'ai.mexerica/postDraft': { at: 0 } } })).toBeNull()
})
