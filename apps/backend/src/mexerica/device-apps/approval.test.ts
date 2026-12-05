import { describe, expect, test } from 'bun:test'

import { approveDeviceAppCall } from './approval'
import { typedByPerson } from './live-turn'
import { memoryCardStore } from './test-doubles'

import type { DeviceAppApprovalDeps } from './approval'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx: PreviewToolContext = {
  userId: 'user-ana',
  teamId: 'team-1',
  sessionId: 'bot-1',
  locale: 'pt-BR',
}
const card = {
  app: 'calendar' as const,
  operation: 'delete_event',
  device: 'Mac',
  arguments: { id: 'e' },
}

/** A clock that moves a second per poll, and a person who answers on the given poll. */
function deps(answer?: { on: number; approve: boolean }) {
  const store = memoryCardStore()
  const frames: Record<string, unknown>[] = []
  let clock = 0
  let polls = 0
  const fake: Partial<DeviceAppApprovalDeps> = {
    store: () => store,
    publish: (_ctx, frame) => {
      frames.push(frame)

      return Promise.resolve()
    },
    now: () => new Date(clock),
    sleep: async () => {
      clock += 1000
      polls += 1
      const doc = store.docs[0]

      if (doc && answer?.on === polls)
        await store.decide(doc._id, ctx.userId, answer.approve, new Date(clock))
    },
    ttlMs: 5000,
    pollMs: 1000,
  }

  return { fake, store, frames }
}

describe('the device app card', () => {
  test('runs once on the person’s approval, then the approval is spent', async () => {
    const { fake, store, frames } = deps({ on: 2, approve: true })

    expect(await approveDeviceAppCall(ctx, { deviceId: 'mac-1' }, card, fake)).toBe(true)
    expect(store.docs[0]).toMatchObject({
      userId: 'user-ana',
      teamId: 'team-1',
      botId: 'bot-1',
      deviceId: 'mac-1',
      status: 'consumed',
    })
    expect(frames[0]).toMatchObject({
      type: 'tool-input-available',
      toolName: 'device_app',
      input: { mexericaDeviceApp: { cardId: store.docs[0]?._id, ...card } },
    })
    expect(frames.map((f) => f.type)).toEqual(['tool-input-available', 'tool-output-available'])
    expect(await store.consume(String(store.docs[0]?._id))).toBe(false)
  })

  test('a refusal changes nothing', async () => {
    const { fake, store } = deps({ on: 1, approve: false })

    expect(await approveDeviceAppCall(ctx, { deviceId: 'mac-1' }, card, fake)).toBe(false)
    expect(store.docs[0]?.status).toBe('rejected')
  })

  test('no answer in time closes the card', async () => {
    const { fake, store, frames } = deps()

    expect(await approveDeviceAppCall(ctx, { deviceId: 'mac-1' }, card, fake)).toBe(false)
    expect(store.docs[0]?.status).toBe('expired')
    expect(frames.at(-1)).toMatchObject({ type: 'tool-output-error' })
  })

  test('it never asks through the Nuphos approval route', async () => {
    const { fake, frames } = deps({ on: 1, approve: true })

    await approveDeviceAppCall(ctx, { deviceId: 'mac-1' }, card, fake)
    expect(frames.some((f) => f.type === 'tool-approval-request')).toBe(false)
  })
})

describe('a message the person typed', () => {
  const typed = { source: 'nuphos', sender: { type: 'user', id: 'user-ana' } }

  test('in a Mexerica app, as themselves', () => {
    expect(typedByPerson(typed, 'user-ana')).toBe(true)
  })

  test('not another agent, a bridge, a token, someone else or no record', () => {
    expect(typedByPerson({ ...typed, source: 'agent.thread' }, 'user-ana')).toBe(false)
    expect(typedByPerson({ ...typed, source: 'slack' }, 'user-ana')).toBe(false)
    expect(typedByPerson({ ...typed, cliTokenId: 't' }, 'user-ana')).toBe(false)
    expect(
      typedByPerson({ ...typed, sender: { ...typed.sender, onBehalfOf: { id: 'x' } } }, 'user-ana'),
    ).toBe(false)
    expect(typedByPerson({ ...typed, unattested: true }, 'user-ana')).toBe(false)
    expect(typedByPerson(typed, 'user-bia')).toBe(false)
    expect(typedByPerson(undefined, 'user-ana')).toBe(false)
  })
})
