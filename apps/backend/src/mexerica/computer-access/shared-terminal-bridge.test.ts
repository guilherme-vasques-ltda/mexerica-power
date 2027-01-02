import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { expect, test } from 'bun:test'

import {
  bridgeDeps,
  handleOpenAbPermissionRequest,
} from '@/lib/claude-code-preview/openab-permission-bridge'

import { refuseSharedTerminal } from './shared-terminal'
import { tellTerminalClosed } from './shared-terminal-notice'

usePlanFirst(noPlanFirst)
useReservedBoundary(noReservedBots)

test('every chat asks whether the terminal is open to this person', () => {
  expect(bridgeDeps.refuseTerminal).toBe(refuseSharedTerminal)
  expect(bridgeDeps.tellTerminalClosed).toBe(tellTerminalClosed)
})

test('a closed terminal refuses and says why, whatever Full Access says', async () => {
  const told: string[] = []
  const shown: unknown[] = []
  const outcome = await handleOpenAbPermissionRequest(
    {
      userId: 'bia',
      conversationId: 'chat-1',
      request: {
        sessionId: 'openab-session',
        toolCall: { toolCallId: 'c-1', title: 'ls', kind: 'execute', rawInput: { command: 'ls' } },
        options: [
          { optionId: 'yes', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'no', name: 'Reject', kind: 'reject_once' },
        ],
      },
      emit: () => {},
      handleTool: (update) => shown.push(update),
    },
    {
      ...bridgeDeps,
      answerWebCall: undefined,
      refuseExecution: undefined,
      getSessionBypass: async () => true,
      refuseTerminal: async () => true,
      tellTerminalClosed: async (bot) => {
        told.push(bot)
      },
    },
  )

  expect(outcome).toEqual({ outcome: { outcome: 'selected', optionId: 'no' } })
  expect(told).toEqual(['chat-1'])
  expect(shown).toMatchObject([{ status: 'failed', revealed: true }])
})
