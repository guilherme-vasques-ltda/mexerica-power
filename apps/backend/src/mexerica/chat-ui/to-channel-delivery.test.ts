import { beforeEach, describe, expect, test } from 'bun:test'

import { agentConversations } from '@/lib/agent/db'
import { useDb } from '@/lib/test/doubles/db'
import { useSlackApi } from '@/lib/test/doubles/slack-api'
import { useSlackInstallations } from '@/lib/test/doubles/slack-installations'
import { portabilityDb } from '@/lib/test/runtime-portability-db'

import type { AgentConversation } from '@/lib/agent/db'
import type * as dbActual from '@/lib/db'

let memory = portabilityDb()
const posted: Record<string, unknown>[] = []

useDb({ db: (() => memory) as unknown as typeof dbActual.db })
useSlackInstallations({
  resolveSlackBotForWorkspace: () =>
    Promise.resolve({ botToken: 'xoxb-test', binding: { scope: 'chat:write' } } as never),
})
useSlackApi({
  postSlackMessage: async (args: Record<string, unknown>) => {
    posted.push(args)

    return { ok: true, ts: '1.1', channel: 'C1' }
  },
})

const { postAgentSlackMessage } = await import('@/lib/slack/agent-message')

beforeEach(async () => {
  memory = portabilityDb()
  posted.length = 0
  await agentConversations().insertOne({
    sessionId: 'chat-1',
    userId: 'owner-1',
    title: 'Chat',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
  } as AgentConversation)
})

describe('channel delivery doubles with chat-ui blocks (MEP-1096)', () => {
  test('postAgentSlackMessage converts mexerica-ui fence into readable Slack mrkdwn without raw JSON', async () => {
    const block = {
      v: 1,
      type: 'info-card',
      props: {
        title: 'Resumo diário',
        stats: [
          { label: 'Pedidos', value: 320, delta: { value: '8%', direction: 'up', good: 'up' } },
        ],
      },
    }

    await postAgentSlackMessage({
      token: 'xoxb-test',
      channel: 'C1',
      text: `Confira os números:\n\n\`\`\`mexerica-ui\n${JSON.stringify(block)}\n\`\`\``,
      from: { sessionId: 'chat-1', slackWorkspaceId: 'T1' },
    })

    expect(posted).toHaveLength(1)
    const delivered = String(posted[0]!.text)

    expect(delivered).toContain('Resumo diário')
    expect(delivered).toContain('320')
    expect(delivered).not.toContain('mexerica-ui')
    expect(delivered).not.toContain('"props"')
  })
})
