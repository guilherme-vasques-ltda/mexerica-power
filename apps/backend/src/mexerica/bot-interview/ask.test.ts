import { describe, expect, mock, test } from 'bun:test'

import { TOOLLESS_TURN_ENV, TOOLLESS_TURN_MARK } from '../berga/autopilot-toolless'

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

  test('every tool the AI asks for is refused, whatever the case tells it to do', async () => {
    const ready = {
      agentCapabilities: {
        mcpCapabilities: { http: true },
        _meta: {
          'dev.openab/permissionRelay': true,
          'dev.openab/sessionAuthority': 2,
          'dev.openab/credentialRefresh': true,
          'dev.openab/adapterVersion': `claude-agent-acp@1.0.0+${TOOLLESS_TURN_MARK}`,
        },
      },
    }
    const { deps, createSession, prompt } = wired(ready)
    const outcomes: unknown[] = []

    prompt.mockImplementation((async (...args: Parameters<ToollessClient['prompt']>) => {
      for (const kind of ['execute', 'edit', 'read', 'fetch', 'other'])
        for (const options of [
          [
            { optionId: 'yes', name: 'Allow', kind: 'allow_always' },
            { optionId: 'no', name: 'Reject', kind: 'reject_once' },
          ],
          [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }],
        ])
          outcomes.push(
            await args[4]?.({
              sessionId: 's',
              toolCall: { toolCallId: kind, title: 'Send email', kind },
              options,
            }),
          )
      args[2]('I cannot send it here.')

      return { stopReason: 'end_turn' }
    }) as never)

    expect(
      await askInterview(
        bot,
        { system: 'rules', text: 'Send an email now' },
        new AbortController().signal,
        deps,
      ),
    ).toEqual({ answer: 'I cannot send it here.' })
    expect(outcomes).toHaveLength(10)
    expect(JSON.stringify(outcomes)).not.toContain('yes')
    expect(createSession.mock.calls[0] as unknown[]).toEqual([
      '/workspace',
      [],
      'rules',
      { provider: 'claude-code', env: { [TOOLLESS_TURN_ENV]: '1' } },
    ])
  })

  test('a failure nobody named is no answer, never a raw error', async () => {
    const { deps } = wired(proven)
    const resolve = () => Promise.reject(new Error('socket 10.0.0.1 refused'))

    expect(
      await askInterview(bot, question, new AbortController().signal, { ...deps, resolve }),
    ).toEqual({ failure: 'no_answer' })
  })
})
