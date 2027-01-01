// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { countDown } from './countdown'

const CALL = { userId: 'u1', teamId: 't1', sessionId: 'helper' }
const SENDS = { what: 'form', to: 'site.test' } as const
const OWNER = { userId: 'u1', deviceId: 'mac', conversationId: 'chat' }
const GRANT = {
  sessionId: '11111111-1111-4111-8111-111111111111',
  generation: 1,
  ...OWNER,
  mode: 'act',
}

type Answer = 'go' | 'cancelled' | 'interrupted' | 'notice_unavailable' | null | Error

function rig(answer: Answer, { open = true, knows = true, own = true, down = false } = {}) {
  const asked: unknown[] = []
  const deps = {
    trace: async () => ({ at: 1, through: ['helper', 'chat'] }),
    chat: async (id: string) =>
      own && id === 'chat' ? { userId: 'u1', teamId: 't1', deviceId: 'mac' } : null,
    connect: async (ctx: { sessionId: string }) => ({
      owner: { ...OWNER, conversationId: ctx.sessionId },
      request: async (op: string, fields?: Record<string, unknown>) => {
        if (down) throw new Error('offline')
        if (op === 'status')
          return open && ctx.sessionId === 'chat' ? { grant: GRANT, countdown: knows } : null
        asked.push(fields)
        if (answer instanceof Error) throw answer

        return answer
      },
    }),
  }

  return { asked, run: () => countDown(CALL, SENDS, 45_000, deps as never) }
}

describe('the question before a send in Chrome', () => {
  test('goes only after a yes', async () => {
    const { asked, run } = rig('go')

    expect(await run()).toBe(true)
    expect(asked).toEqual([{ grant: GRANT, ...SENDS, waitMs: 45_000 }])
  })

  test.each([
    'cancelled',
    'interrupted',
    'notice_unavailable',
    null,
    new Error('late'),
  ] satisfies Answer[])('%s keeps it in', async (answer) => {
    expect(await rig(answer).run()).toBe(false)
  })

  test('with no session open, or an app from before this, it goes at once', async () => {
    for (const how of [{ open: false }, { knows: false }]) {
      const { asked, run } = rig('cancelled', how)

      expect(await run()).toBe(true)
      expect(asked).toEqual([])
    }
  })

  test('a computer that does not answer only holds the work of Skyberga itself', async () => {
    expect(await rig('go', { down: true }).run()).toBe(false)
    expect(await rig('go', { down: true, own: false }).run()).toBe(true)
  })
})
