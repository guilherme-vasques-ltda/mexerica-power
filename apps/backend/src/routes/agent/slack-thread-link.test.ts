import { afterEach, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'

import { buildSlackThreadLink } from './conversation-view'

import type { SlackAgentThread } from '@/lib/slack/agent-bot'

const { botToken, apiBaseUrl } = config.slack

afterEach(() => {
  Object.assign(config.slack, { botToken, apiBaseUrl })
})

test('the permalink of a Slack thread is asked at the configured Slack address', async () => {
  Object.assign(config.slack, {
    botToken: 'fixture-token',
    apiBaseUrl: 'https://slack.example.test/api',
  })
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ ok: true, permalink: 'https://acme.slack.com/archives/C1/p1' }),
  )

  try {
    const link = await buildSlackThreadLink({
      slackWorkspaceId: 'T1',
      slackChannelId: 'C1',
      slackThreadTs: '1.2',
    } as SlackAgentThread)

    expect(link?.url).toBe('https://acme.slack.com/archives/C1/p1')
    expect(fetch.mock.calls[0]?.[0]).toBe(
      'https://slack.example.test/api/chat.getPermalink?channel=C1&message_ts=1.2',
    )
  } finally {
    fetch.mockRestore()
  }
})
