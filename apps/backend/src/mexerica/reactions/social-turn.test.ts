import { describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { AGENT_STREAM_DONE_EVENT, AGENT_TURN_COMPLETE_EVENT } from '@/routes/agent/constants'
import { createAgentRun } from '@/routes/agent/run-registry'

import { chatTurnOrReaction } from './social-turn'

import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

const memory = portabilityDb()

useDb({ db: () => memory })

const args = () =>
  ({
    run: createAgentRun('owner', 'bot', crypto.randomUUID()),
    sessionId: 'bot',
  }) as never as PreviewChatTurnArgs

describe('the app’s turn or only a reaction', () => {
  test('a reaction ends the run as a finished turn, and no turn runs', async () => {
    const turn = args()
    const ran: unknown[] = []

    await chatTurnOrReaction(turn, {
      react: () => Promise.resolve(true),
      turn: (a) => {
        ran.push(a)

        return Promise.resolve(undefined)
      },
    })
    const frames = turn.run.frames.join('')

    expect(ran).toEqual([])
    expect(turn.run.done).toBe(true)
    expect(turn.run.lastFinishReason).toBe('stop')
    expect(frames).toContain(AGENT_TURN_COMPLETE_EVENT)
    expect(frames).toContain(AGENT_STREAM_DONE_EVENT)
  })

  test('no reaction, or one that failed, runs the turn', async () => {
    for (const react of [() => Promise.resolve(false), () => Promise.reject(new Error('down'))]) {
      const turn = args()
      const ran: unknown[] = []

      await chatTurnOrReaction(turn, {
        react,
        turn: (a) => {
          ran.push(a)

          return Promise.resolve(undefined)
        },
      })
      expect(ran).toEqual([turn])
      expect(turn.run.done).toBe(false)
    }
  })
})
