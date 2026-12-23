// MEP-1574: the other half of the app's contract test (apps/desktop/src/mexerica/turn-pause/contract.test.ts):
// the same literals, from the server's side. A change on one side breaks the test of the other.
import { describe, expect, test } from 'bun:test'

import { queuedChatBody, queuedChatContext } from '@/routes/agent/session-queue-body'
import { turnPausedFrame } from '@/mexerica/turn-guards/frames'

import { turnPauseCapabilities } from './routes'

describe('what the server announces for a paused turn', () => {
  test('is the version and the three parts, only while the flag is on', () => {
    expect(turnPauseCapabilities(true)).toEqual({
      turnPause: { version: 1, continue: true, cancel: true, reassign: true, chats: true },
    })
    expect(turnPauseCapabilities(false)).toEqual({})
  })

  test('the paused frame carries ids and a tool name, nothing more', () => {
    const frame = turnPausedFrame({
      id: 'p1',
      code: 'repeat',
      count: 12,
      tool: 'Read',
      canReassign: true,
    })

    expect(frame).toEqual({
      type: 'atlas-turn-guard',
      guard: 'paused',
      pauseId: 'p1',
      code: 'repeat',
      count: 12,
      tool: 'Read',
      canReassign: true,
    })
  })
})

describe('the app announces it can decide a paused turn', () => {
  const context = (turnPause: unknown) =>
    queuedChatContext(
      { req: { header: () => undefined } } as never,
      'en',
      { clientCapabilities: { turnPause } as never },
      undefined,
    )

  test('only a literal true counts, as the app sends it in clientCapabilities.turnPause', () => {
    expect(context(true).turnPause).toBe(true)
    for (const value of [undefined, false, 'true', 1, {}])
      expect(context(value).turnPause).toBeUndefined()
  })

  test('what an older app, the CLI or the extension sends never counts', () => {
    for (const capabilities of [
      undefined,
      {},
      { localTools: false },
      { serverQueue: true },
      { localTools: false, serverQueue: true, uiCatalog: ['info-card@1'] },
    ])
      expect(
        queuedChatContext(
          { req: { header: () => undefined } } as never,
          'en',
          { clientCapabilities: capabilities as never },
          undefined,
        ).turnPause,
      ).toBeUndefined()
  })

  test('only the apps that draw the card announce it, in a direct conversation and in a chat', async () => {
    const announces = async (path: string) => {
      const source = await Bun.file(new URL(`../../../../${path}`, import.meta.url)).text()

      expect(source).toContain('clientCapabilities')

      return /turnPause\b|TurnPauses\.ANNOUNCED/u.test(source)
    }

    for (const path of [
      'desktop/electron/agent/chat-request.ts',
      'desktop/electron/agent/channels.ts',
      'ios/nuphos-ios/Mexerica/OfflineSend/ChatSession+OfflineSend.swift',
      'ios/nuphos-ios/Services/Chat/ChannelSession.swift',
      'android/app/src/main/java/ai/nuphos/android/session/ChatSession.kt',
      'android/app/src/main/java/ai/nuphos/android/session/ChannelSession.kt',
    ])
      expect(await announces(path)).toBe(true)
    for (const path of ['cli/src/transcript.rs', 'extension/src/api/mexerica-client.ts'])
      expect(await announces(path)).toBe(false)
  })

  test('a send that waited in the queue keeps what its app announced', () => {
    const chat = { ...context(true), streamId: 's', message: { id: 'm', role: 'user', parts: [] } }

    expect(queuedChatBody('sess', 'team', chat as never).clientCapabilities?.turnPause).toBe(true)
    expect(
      queuedChatBody('sess', 'team', { ...chat, turnPause: undefined } as never).clientCapabilities
        ?.turnPause,
    ).toBeUndefined()
  })
})
