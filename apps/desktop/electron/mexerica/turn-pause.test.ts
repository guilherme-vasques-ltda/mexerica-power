import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

class AtlasHttpError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const calls: { method: string; route: string; body?: unknown }[] = []
const server: { reply: (route: string) => unknown } = { reply: () => ({ ok: true }) }

mock.module('../agent/http.ts', {
  namedExports: {
    AtlasHttpError,
    teamQuery: (teamId?: string) => (teamId ? `?teamId=${teamId}` : ''),
    callJson: async (method: string, route: string, body?: unknown) => {
      calls.push({ method, route, body })

      return server.reply(route)
    },
  },
})

const pause = await import('./turn-pause.ts')

test('an old server, or any failure, turns the card off', async () => {
  server.reply = () => {
    throw new Error('route_not_found')
  }
  assert.deepEqual(await pause.readTurnPauseCapabilities(), {
    continue: false,
    cancel: false,
    reassign: false,
    chats: false,
  })
  server.reply = () => ({})
  assert.equal((await pause.readTurnPauseCapabilities()).continue, false)
})

test('a server that announces the pause turns its parts on', async () => {
  calls.length = 0
  server.reply = () => ({
    turnPause: { version: 1, continue: true, cancel: true, reassign: false, chats: true },
  })
  assert.deepEqual(await pause.readTurnPauseCapabilities(), {
    continue: true,
    cancel: true,
    reassign: false,
    chats: true,
  })
  assert.equal(calls[0]?.route, '/agent/mexerica-turn-pause/capabilities')
})

test('the open pause is read from the server for the conversation, and a failure is no pause', async () => {
  calls.length = 0
  server.reply = () => ({
    pause: { id: 'p1', status: 'paused', code: 'cycle', count: 6, tool: null, candidates: [] },
  })
  assert.equal((await pause.readTurnPause('s 1', 'team1'))?.id, 'p1')
  assert.equal(calls[0]?.route, '/agent/conversations/s%201/mexerica-turn-pause?teamId=team1')
  server.reply = () => {
    throw new Error('offline')
  }
  assert.equal(await pause.readTurnPause('s1'), null)
})

test('the pauses of a chat are read from the chat, and a failed read is not an empty list', async () => {
  calls.length = 0
  const item = { id: 'p1', status: 'paused', code: 'repeat', count: 12, candidates: [] }

  server.reply = () => ({ pauses: [{ ...item, sessionId: 'bot-a', botName: 'Nina' }] })
  assert.deepEqual(
    (await pause.readChatTurnPauses('c 1', 'team1')).map(({ sessionId, canDecide }) => [
      sessionId,
      canDecide,
    ]),
    [['bot-a', false]],
  )
  assert.equal(calls[0]?.route, '/agent/conversations/c%201/mexerica-turn-pauses?teamId=team1')
  server.reply = () => {
    throw new Error('offline')
  }
  await assert.rejects(pause.readChatTurnPauses('c1'))
})

test('each answer goes to its own route; Reassign names the Bot', async () => {
  calls.length = 0
  server.reply = () => ({ ok: true, already: false })
  assert.equal(await pause.answerTurnPause('s1', 'p1', 'continue', 't'), 'done')
  assert.equal(await pause.answerTurnPause('s1', 'p1', 'cancel'), 'done')
  assert.equal(await pause.answerTurnPause('s1', 'p1', 'reassign', 't', 'bot-b'), 'done')
  assert.deepEqual(
    calls.map((c) => [c.method, c.route, c.body]),
    [
      ['POST', '/agent/conversations/s1/mexerica-turn-pause/p1/continue?teamId=t', {}],
      ['POST', '/agent/conversations/s1/mexerica-turn-pause/p1/cancel', {}],
      [
        'POST',
        '/agent/conversations/s1/mexerica-turn-pause/p1/reassign?teamId=t',
        { targetSessionId: 'bot-b' },
      ],
    ],
  )
})

test('a second click hears that it already happened', async () => {
  server.reply = () => ({ ok: true, already: true })
  assert.equal(await pause.answerTurnPause('s1', 'p1', 'continue'), 'already')
})

test('what the server refuses becomes a word the card can show', async () => {
  const cases: [number, string][] = [
    [409, 'settled'],
    [410, 'expired'],
    [404, 'gone'],
    [403, 'refused'],
    [500, 'failed'],
  ]

  for (const [status, word] of cases) {
    server.reply = () => {
      throw new AtlasHttpError('x', status)
    }
    assert.equal(await pause.answerTurnPause('s1', 'p1', 'continue'), word)
  }
  server.reply = () => {
    throw new Error('offline')
  }
  assert.equal(await pause.answerTurnPause('s1', 'p1', 'continue'), 'failed')
})

test('the channel refuses an action it does not know without calling the server', async () => {
  calls.length = 0
  const answer = pause.turnPauseChannels['agent:mexericaAnswerTurnPause']

  assert.equal(await answer({}, 's1', 'p1', 'delete'), 'failed')
  assert.equal(calls.length, 0)
})
