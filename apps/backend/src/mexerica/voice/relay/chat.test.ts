import { describe, expect, test } from 'bun:test'

import { guarded, lastReport, replyTo } from './chat'
import { followed } from './followed'
import { STOPPED } from './words'

import type { ChatBridge } from './chat'

describe('every read and write checks access again', () => {
  function bridge() {
    const done: string[] = []
    const inner: ChatBridge = {
      reply: (messageId) => {
        done.push(`reply ${messageId}`)

        return Promise.resolve('hello')
      },
      working: () => {
        done.push('working')

        return Promise.resolve(true)
      },
      asks: () => {
        done.push('asks')

        return Promise.resolve([])
      },
      answer: (key) => {
        done.push(`answer ${key}`)

        return Promise.resolve('taken')
      },
      news: () => {
        done.push('news')

        return Promise.resolve(null)
      },
      send: (text) => {
        done.push(`send ${text}`)

        return Promise.resolve({ id: 'msg-1' })
      },
    }

    return { inner, done }
  }
  const everything = async (chat: ChatBridge) => [
    await chat.reply('msg-1'),
    await chat.working(),
    await chat.asks(),
    await chat.answer('wait-1', { verdict: 'yes', words: 'sim' }),
    await chat.news(),
    await chat.send('oi'),
  ]

  test('with access, every read and write goes through', async () => {
    const { inner, done } = bridge()
    let lost = 0
    const chat = guarded(
      inner,
      () => Promise.resolve(true),
      () => lost++,
    )

    await everything(chat)
    expect(done).toEqual(['reply msg-1', 'working', 'asks', 'answer wait-1', 'news', 'send oi'])
    expect(lost).toBe(0)
  })

  test('access lost, or a check that fails: nothing is read or sent, and the call ends', async () => {
    for (const mayUse of [
      () => Promise.resolve(false),
      () => Promise.reject(new Error('team gone')),
    ]) {
      const { inner, done } = bridge()
      let lost = 0
      const chat = guarded(inner, mayUse, () => lost++)

      expect(await everything(chat)).toEqual([null, false, [], 'changed', null, null])
      expect(done).toEqual([])
      expect(lost).toBe(6)
    }
  })

  test('reads asked at once share one check, and a later read checks again', async () => {
    const { inner } = bridge()
    let checks = 0
    const chat = guarded(
      inner,
      () => {
        checks++

        return Promise.resolve(true)
      },
      () => undefined,
    )

    await Promise.all([chat.working(), chat.asks()])
    expect(checks).toBe(1)
    await chat.reply('msg-1')
    expect(checks).toBe(2)
  })
})

const message = (messageId: string, role: string, text: string, metadata?: unknown) => ({
  messageId,
  role,
  parts: [{ type: 'text', text }],
  metadata,
})

describe('the answer to one message', () => {
  const chat = [
    message('u-0', 'user', 'an older request'),
    message('a-0', 'assistant', 'ANOTHER TURN BEFORE'),
    message('u-1', 'user', 'run the tests'),
    message('a-1', 'assistant', 'Running.'),
    message('a-2', 'assistant', 'All 12 pass.'),
    message('u-2', 'user', 'someone else asks'),
    message('a-3', 'assistant', 'ANOTHER TURN AFTER'),
  ]

  test('is what the Bot said after it and before the next message, and nothing else', () => {
    expect(replyTo(chat, 'u-1')).toBe('Running.\n\nAll 12 pass.')
    expect(replyTo(chat, 'u-9')).toBeNull()
    expect(replyTo(chat.slice(0, 3), 'u-1')).toBeNull()
  })

  test('what it wrote around its tools stays apart, and a request that was cut off says so', () => {
    const parts = [
      { type: 'text', text: 'Vou buscar.' },
      { type: 'tool', toolName: 'search' },
      { type: 'text', text: 'Custa 10.*Conversation interrupted*' },
    ]

    expect(
      replyTo([message('u-1', 'user', 'x'), { messageId: 'a', role: 'assistant', parts }], 'u-1'),
    ).toBe(`Vou buscar.\n\nCusta 10.\n\n${STOPPED}`)
  })

  test('work that reports back is told from a message somebody sent', () => {
    const sentAt = new Date().toISOString()
    const from = (source: string, id: string) => ({
      version: 1,
      source,
      sender: { type: source === 'agent.thread' ? 'agent' : 'system', id, displayName: 'x' },
      sentAt,
      ...(source === 'agent.thread' ? { sourceSessionId: id } : {}),
    })

    for (const [metadata, reports] of [
      [from('agent.thread', 'task'), true],
      [from('agent.resource', 'nuphos:decision'), true],
      [from('agent.resource', 'channel:c1'), false],
      [undefined, false],
    ] as const)
      expect(lastReport([...chat, message('r-1', 'user', 'done', metadata)])).toBe(
        reports ? 'r-1' : null,
      )
  })
})

describe('following a request to its end', () => {
  const follow = (steps: { queued?: boolean; busy: boolean; roles: string[] }[], over = 99) => {
    let at = 0
    const now = () => steps[Math.min(at, steps.length - 1)]!

    return followed({
      userId: 'person',
      sessionId: 'conv-1',
      messageId: 'm-0',
      pollMs: 1,
      startMs: 5,
      queued: () => Promise.resolve(now().queued === true),
      busy: () => Promise.resolve(now().busy),
      history: () => {
        const { roles } = now()

        at++

        return Promise.resolve(roles.map((role, i) => ({ messageId: `m-${String(i)}`, role })))
      },
      over: () => at > over,
    })
  }

  test('it is over when nothing runs any more, or when a later message was taken', async () => {
    expect(
      await follow([
        { busy: true, roles: [] },
        { busy: true, roles: ['user'] },
        { busy: false, roles: ['user', 'assistant'] },
      ]),
    ).toBe('m-0')
    expect(await follow([{ busy: true, roles: ['user', 'assistant', 'user'] }])).toBe('m-0')
  })

  test('a message that never showed is not known to have run, and a call that ended stops looking', async () => {
    expect(await follow([{ busy: false, roles: [] }])).toBeNull()
    expect(await follow([{ busy: true, roles: ['user'] }], 1)).toBeNull()
  })
})
