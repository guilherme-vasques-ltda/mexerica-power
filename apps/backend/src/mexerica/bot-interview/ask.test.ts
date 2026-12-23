import { describe, expect, mock, test } from 'bun:test'

import { askInterview, canInterview } from './ask'

import type { ToollessClient } from '../own-ai-answer'
import type { InterviewBot } from './ask'

const bot = { sessionId: 'bot', userId: 'ana', teamId: 'team' } as InterviewBot
const question = { system: 'rules', text: 'case' }
const proven = {
  agentCapabilities: { _meta: { 'ai.mexerica/toollessTurn': 1 } },
}

function wired(init: Record<string, unknown>, provider = 'claude-code') {
  const createSession = mock(() => Promise.resolve({ sessionId: 's' }))
  const prompt = mock(() => Promise.resolve({ stopReason: 'end_turn' }))
  const client = {
    initialize: () => Promise.resolve(init),
    createSession,
    prompt,
    cancel: () => {},
    closeSession: () => Promise.resolve(),
    close: () => {},
  } as unknown as ToollessClient

  return {
    createSession,
    prompt,
    deps: {
      resolve: () => Promise.resolve({ endpoint: {} as never, runtime: provider as never }),
      connect: () => Promise.resolve(client),
    },
  }
}

describe('asking a Bot in an interview', () => {
  test('offers it only where a session can prove it has no tools', () => {
    expect(canInterview({})).toBe(true)
    expect(canInterview({ agentRuntime: 'codex' } as never)).toBe(false)
  })

  test('a computer that proves nothing never opens a session', async () => {
    for (const init of [{}, proven]) {
      const { deps, createSession, prompt } = wired(init)

      expect(await askInterview(bot, question, new AbortController().signal, deps)).toEqual({
        failure: 'unsupported',
      })
      expect(createSession).not.toHaveBeenCalled()
      expect(prompt).not.toHaveBeenCalled()
    }
  })

  test('another AI behind the Bot is refused before connecting', async () => {
    const { deps } = wired(proven, 'codex')
    const connect = mock(deps.connect)

    expect(
      await askInterview(bot, question, new AbortController().signal, { ...deps, connect }),
    ).toEqual({ failure: 'unsupported' })
    expect(connect).not.toHaveBeenCalled()
  })

  test('a failure nobody named is no answer, never a raw error', async () => {
    const { deps } = wired(proven)
    const resolve = () => Promise.reject(new Error('socket 10.0.0.1 refused'))

    expect(
      await askInterview(bot, question, new AbortController().signal, { ...deps, resolve }),
    ).toEqual({ failure: 'no_answer' })
  })
})
