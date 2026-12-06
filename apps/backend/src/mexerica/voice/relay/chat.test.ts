import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { agentRuns } from '@/lib/agent/run-admission'
import * as waiter from '@/lib/claude-code-preview/decision-waiter'

import { conversationBridge, guarded } from './chat'

import type { ChatBridge } from './chat'

const frame = (event: Record<string, unknown>) => `data: ${JSON.stringify(event)}\n\n`

afterEach(() => {
  agentRuns.delete('voice-chat-test')
})

describe('the card the server knows', () => {
  test('frames that name a tool and input never make a card: the wait has neither', async () => {
    const wait: waiter.PreviewWait = {
      waitId: 'wait-1',
      userId: 'person',
      sessionId: 'conv-1',
      kind: 'agent-permission',
      ref: 'call-1',
      createdAt: 1,
    }
    const pending = spyOn(waiter, 'listPendingPreviewWaits').mockResolvedValue([wait])

    agentRuns.set('voice-chat-test', {
      userId: 'person',
      sessionId: 'conv-1',
      done: false,
      frames: [
        frame({
          type: 'tool-input-available',
          toolCallId: 'call-1',
          toolName: 'read',
          input: { file_path: 'a.ts' },
        }),
        frame({ type: 'tool-approval-request', toolCallId: 'call-1', approvalId: 'openab:wait-1' }),
      ],
    } as unknown as typeof agentRuns extends Map<string, infer R> ? R : never)
    try {
      expect(await conversationBridge({ userId: 'person', sessionId: 'conv-1' }).waiting()).toEqual(
        { count: 1, ids: ['wait-1'], card: null },
      )
    } finally {
      pending.mockRestore()
    }
  })
})

describe('every read and write checks access again', () => {
  function bridge() {
    const done: string[] = []
    const inner: ChatBridge = {
      recent: () => {
        done.push('recent')

        return Promise.resolve([{ role: 'bot', text: 'hello' }])
      },
      working: () => {
        done.push('working')

        return Promise.resolve(true)
      },
      waiting: () => {
        done.push('waiting')

        return Promise.resolve({ count: 1, ids: ['wait-1'], card: null })
      },
      find: () => {
        done.push('find')

        return Promise.resolve({ waitId: 'wait-1', userId: 'person', sessionId: 'conv-1' })
      },
      allowOnce: (waitId) => {
        done.push(`allow ${waitId}`)

        return Promise.resolve(true)
      },
      send: (text) => {
        done.push(`send ${text}`)

        return Promise.resolve(true)
      },
    }

    return { inner, done }
  }
  const everything = async (chat: ChatBridge) => [
    await chat.recent(1),
    await chat.working(),
    await chat.waiting(),
    await chat.find('call-1'),
    await chat.allowOnce('wait-1'),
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
    expect(done).toEqual(['recent', 'working', 'waiting', 'find', 'allow wait-1', 'send oi'])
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

      expect(await everything(chat)).toEqual([
        [],
        false,
        { count: 0, ids: [], card: null },
        null,
        false,
        false,
      ])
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

    await Promise.all([chat.working(), chat.waiting()])
    expect(checks).toBe(1)
    await chat.recent(1)
    expect(checks).toBe(2)
  })
})
