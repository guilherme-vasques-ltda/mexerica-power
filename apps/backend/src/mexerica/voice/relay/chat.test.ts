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

describe('every write checks access again', () => {
  function bridge() {
    const done: string[] = []
    const inner: ChatBridge = {
      recent: () => Promise.resolve([]),
      working: () => Promise.resolve(false),
      waiting: () => Promise.resolve({ count: 0, ids: [], card: null }),
      find: () => Promise.resolve(null),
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

  test('with access, the message and the decision go through', async () => {
    const { inner, done } = bridge()
    let lost = 0
    const chat = guarded(
      inner,
      () => Promise.resolve(true),
      () => lost++,
    )

    expect(await chat.send('oi')).toBe(true)
    expect(await chat.allowOnce('wait-1')).toBe(true)
    expect(done).toEqual(['send oi', 'allow wait-1'])
    expect(lost).toBe(0)
  })

  test('access lost, or a check that fails: nothing reaches the Bot and the call ends', async () => {
    for (const mayWrite of [
      () => Promise.resolve(false),
      () => Promise.reject(new Error('team gone')),
    ]) {
      const { inner, done } = bridge()
      let lost = 0
      const chat = guarded(inner, mayWrite, () => lost++)

      expect(await chat.send('oi')).toBe(false)
      expect(await chat.allowOnce('wait-1')).toBe(false)
      expect(done).toEqual([])
      expect(lost).toBe(2)
    }
  })
})
