import { beforeEach, describe, expect, test } from 'bun:test'

import { useSlackAgentBot } from '@/lib/test/doubles/slack-agent-bot'
import { useSlackInstallations } from '@/lib/test/doubles/slack-installations'

const marked: string[] = []

useSlackInstallations({
  resolveSlackBotForWorkspace: () =>
    Promise.resolve({ botToken: 'xoxb-1', botUserId: 'UBOT' } as never),
})
useSlackAgentBot({
  markSlackEvent: (_id: string, status: string) => {
    marked.push(status)

    return Promise.resolve()
  },
})

const { handleThreadMessage } = await import('@/routes/slack/thread-message')

beforeEach(() => {
  marked.length = 0
})

describe('handleThreadMessage', () => {
  test('a top-level channel message wakes no conversation', async () => {
    await handleThreadMessage({
      type: 'event_callback',
      team_id: 'T1',
      event_id: 'Ev1',
      event: { type: 'message', channel: 'C1', user: 'U1', ts: '10.1', text: 'hello' },
    } as never)

    expect(marked).toEqual(['ignored'])
  })
})
