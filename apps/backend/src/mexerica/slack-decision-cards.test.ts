import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { useSlackAgentBot } from '@/lib/test/doubles/slack-agent-bot'
import { useSlackApi } from '@/lib/test/doubles/slack-api'
import { useSlackInstallations } from '@/lib/test/doubles/slack-installations'

import type { DecisionCardRequest } from './slack-decision-cards'
import type { SlackAgentThread } from '@/lib/slack/agent-bot'

type SlackPostCall = {
  token: string
  channel: string
  threadTs?: string
  text: string
  blocks?: unknown[]
}
type SlackUpdateCall = {
  token: string
  channel: string
  ts: string
  text: string
  blocks?: unknown[]
}

const posted: SlackPostCall[] = []
const updated: SlackUpdateCall[] = []
const dbUpdates: { filter: Record<string, unknown>; update: Record<string, unknown> }[] = []

let activeThread: SlackAgentThread | null = null
let activeBotToken: string | null = 'xoxb-test'
let failPost = false
let failUpdate = false

useDb({
  db: () => ({
    collection: () => ({
      updateOne: (filter: Record<string, unknown>, update: Record<string, unknown>) => {
        dbUpdates.push({ filter, update })

        return Promise.resolve({ matchedCount: 1 })
      },
    }),
  }),
})
useSlackAgentBot({
  getSlackAgentThreadBySessionId: () => Promise.resolve(activeThread),
})
useSlackInstallations({
  resolveSlackBotForWorkspace: () =>
    Promise.resolve(
      activeBotToken
        ? { botToken: activeBotToken, botUserId: 'UBOT', nuphosTeamId: 'team-1', binding: null }
        : null,
    ),
})
useSlackApi({
  postSlackMessage: (args) => {
    if (failPost) return Promise.reject(new Error('slack post failed'))
    posted.push(args)

    return Promise.resolve({ ok: true, ts: '1700000001.000100' })
  },
  updateSlackMessage: (args) => {
    if (failUpdate) return Promise.reject(new Error('slack update failed'))
    updated.push(args)

    return Promise.resolve({ ok: true })
  },
})

const {
  DECISION_CHOICE_ACTION_PREFIX,
  DECISION_OPEN_ACTION,
  buildDecisionCardBlocks,
  buildResolvedDecisionBlocks,
  canAnswerInlineInSlack,
  decisionOpenUrl,
  parseDecisionChoiceValue,
  publishDecisionToSlack,
  reconcileSlackDecisionCards,
} = await import('./slack-decision-cards')

const baseRequest = (extra: Partial<DecisionCardRequest> = {}): DecisionCardRequest => ({
  id: 'req-1',
  category: 'preference',
  question: 'Deploy target?',
  body: 'Pick where to deploy this release.',
  options: ['Staging', 'Production'],
  askedAt: new Date('2026-12-01T00:00:00Z'),
  status: 'open',
  ...extra,
})

beforeEach(() => {
  posted.length = 0
  updated.length = 0
  dbUpdates.length = 0
  activeThread = null
  activeBotToken = 'xoxb-test'
  failPost = false
  failUpdate = false
})

describe('Slack decision card Block Kit builder', () => {
  test('renders interactive buttons for single-select options with sanitized mrkdwn and compact payload', () => {
    const request = baseRequest({
      question: 'Deploy <!channel> & <@U999>?',
      body: 'Check <https://evil.example|spoof> & tradeoffs.',
      options: ['Staging', 'Production', 'Canary'],
    })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request }) as {
      type: string
      text?: { text: string }
      elements?: Record<string, unknown>[]
    }[]

    expect(canAnswerInlineInSlack(request, 'sess-1')).toBe(true)
    expect(blocks.map((block) => block.type)).toEqual(['section', 'actions', 'context'])
    expect(blocks[0]?.text?.text).toContain('&lt;!channel&gt; &amp; &lt;@U999&gt;')
    expect(blocks[0]?.text?.text).not.toContain('<!channel>')
    expect(blocks[0]?.text?.text).toContain('&lt;https://evil.example|spoof&gt;')

    const buttons = blocks[1]?.elements as {
      type: string
      style?: string
      action_id: string
      text: { text: string }
      value: string
    }[]

    expect(buttons).toHaveLength(3)
    expect(buttons[0]?.style).toBe('primary')
    expect(buttons[1]?.style).toBeUndefined()
    expect(buttons.map((b) => b.action_id)).toEqual([
      `${DECISION_CHOICE_ACTION_PREFIX}0`,
      `${DECISION_CHOICE_ACTION_PREFIX}1`,
      `${DECISION_CHOICE_ACTION_PREFIX}2`,
    ])
    expect(buttons[0]?.value.length).toBeLessThanOrEqual(2000)
    expect(parseDecisionChoiceValue(buttons[2]!.value)).toEqual({
      sessionId: 'sess-1',
      requestId: 'req-1',
      optionIndex: 2,
    })
  })

  test('truncates long option labels to Slack 75-char button limit and adds a full option legend', () => {
    const longOption =
      'Use blue-green rollout with automated canary metrics validation across all regions'
    const request = baseRequest({ options: [longOption, 'Skip rollout'] })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request }) as {
      type: string
      text?: { text: string }
      elements?: { text?: { text: string } }[]
    }[]
    const buttonText = blocks[1]?.elements?.[0]?.text?.text ?? ''

    expect(buttonText.length).toBeLessThanOrEqual(75)
    expect(buttonText.endsWith('…')).toBe(true)
    expect(blocks[0]?.text?.text).toContain(`1. ${longOption}`)
  })

  test.each([
    ['multiSelect', { multiSelect: true }],
    ['free-text without options', { options: undefined }],
    ['multiple questions', { questions: [{ question: 'Q1?' }, { question: 'Q2?' }] }],
    ['overflow options (>5)', { options: ['1', '2', '3', '4', '5', '6'] }],
    [
      'computer category',
      { category: 'computer' as const, desktop: { deviceId: 'd1', display: 0, title: 'Mac' } },
    ],
    ['integration providers', { category: 'integration' as const, providers: ['github'] }],
    [
      'integration credentials',
      {
        category: 'integration' as const,
        credentials: [{ provider: 'personal' as const, id: 'gmail' as const }],
      },
    ],
    ['mexericaConnect card', { mexericaConnect: { service: 'notion' } }],
    ['mexericaSettings card', { mexericaSettings: { proposalId: 'p1' } }],
  ])('renders Open in Mexerica link-only card for %s', (_label, extra) => {
    const request = baseRequest(extra)
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request }) as {
      type: string
      elements?: { action_id?: string; url?: string; text?: { text: string } }[]
    }[]

    expect(canAnswerInlineInSlack(request, 'sess-1')).toBe(false)
    const actions = blocks.find((b) => b.type === 'actions')

    expect(actions?.elements).toHaveLength(1)
    expect(actions?.elements?.[0]).toMatchObject({
      action_id: DECISION_OPEN_ACTION,
      url: decisionOpenUrl('sess-1', 'team-1'),
      text: { text: 'Open in Mexerica' },
    })
    expect(actions?.elements?.[0]?.url).toStartWith('mexerica://open?path=')
  })

  test('credential and secret cards never leak secretName, fields, site, or body into Slack blocks', () => {
    const request = baseRequest({
      category: 'credential',
      question: 'Provide API credentials',
      body: 'Paste the secret key for production billing',
      secretName: 'STRIPE_LIVE_SECRET',
      fields: [{ name: 'API_KEY', label: 'Secret API Key' }],
      site: 'dashboard.stripe.com',
      options: ['Done', 'Skip'],
    })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request })
    const serialized = JSON.stringify(blocks)

    expect(canAnswerInlineInSlack(request, 'sess-1')).toBe(false)
    expect(serialized).not.toContain('STRIPE_LIVE_SECRET')
    expect(serialized).not.toContain('API_KEY')
    expect(serialized).not.toContain('dashboard.stripe.com')
    expect(serialized).not.toContain('production billing')
    expect(serialized).toContain('Open in Mexerica')
  })

  test('falls back to Open in Mexerica if encoded button value exceeds Slack 2000-char limit', () => {
    const request = baseRequest({ id: 'r'.repeat(2000) })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request }) as {
      type: string
      elements?: { action_id?: string }[]
    }[]

    expect(canAnswerInlineInSlack(request, 'sess-1')).toBe(false)
    expect(blocks.find((b) => b.type === 'actions')?.elements?.[0]?.action_id).toBe(
      DECISION_OPEN_ACTION,
    )
  })

  test('parseDecisionChoiceValue rejects malformed, negative, non-integer, or oversized payloads', () => {
    expect(parseDecisionChoiceValue('')).toBeNull()
    expect(parseDecisionChoiceValue('not-json')).toBeNull()
    expect(parseDecisionChoiceValue(JSON.stringify({ sessionId: 's', requestId: 'r' }))).toBeNull()
    expect(
      parseDecisionChoiceValue(JSON.stringify({ sessionId: 's', requestId: 'r', optionIndex: -1 })),
    ).toBeNull()
    expect(
      parseDecisionChoiceValue(
        JSON.stringify({ sessionId: 's', requestId: 'r', optionIndex: 1.5 }),
      ),
    ).toBeNull()
    expect(parseDecisionChoiceValue('x'.repeat(2001))).toBeNull()
  })

  test('buildResolvedDecisionBlocks removes interactive actions and escapes question text', () => {
    const blocks = buildResolvedDecisionBlocks({
      question: 'Ship <!here>?',
      statusText: '✓ Answered in Mexerica',
    }) as { type: string; text?: { text: string } }[]

    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.type).toBe('section')
    expect(blocks[0]?.text?.text).toContain('*Ship &lt;!here&gt;?*')
    expect(blocks[0]?.text?.text).toContain('✓ Answered in Mexerica')
  })
})

describe('Slack decision card publishing and reconciliation', () => {
  test('posts card to bound Slack thread and records message ref on InputRequest', async () => {
    activeThread = {
      slackWorkspaceId: 'T1',
      slackChannelId: 'C1',
      slackThreadTs: '1700000000.000001',
      teamId: 'team-1',
      agentUserId: 'owner-1',
      sessionId: 'sess-1',
      createdBySlackUserId: 'U1',
      origin: 'slack',
      createdAt: new Date(),
      lastActiveAt: new Date(),
    }

    const ref = await publishDecisionToSlack({
      sessionId: 'sess-1',
      ownerUserId: 'owner-1',
      teamId: 'team-1',
      request: baseRequest(),
    })

    expect(ref).toEqual({ workspaceId: 'T1', channel: 'C1', ts: '1700000001.000100' })
    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({
      token: 'xoxb-test',
      channel: 'C1',
      threadTs: '1700000000.000001',
    })
    expect(dbUpdates).toHaveLength(1)
    expect(dbUpdates[0]).toEqual({
      filter: {
        sessionId: 'sess-1',
        userId: 'owner-1',
        inputRequests: { $elemMatch: { id: 'req-1', status: 'open' } },
      },
      update: {
        $push: {
          'inputRequests.$.slackMessages': {
            workspaceId: 'T1',
            channel: 'C1',
            ts: '1700000001.000100',
          },
        },
      },
    })
  })

  test('does nothing when session is not bound to Slack, and swallows Slack post errors', async () => {
    expect(
      await publishDecisionToSlack({
        sessionId: 'sess-unbound',
        ownerUserId: 'owner-1',
        request: baseRequest(),
      }),
    ).toBeNull()
    expect(posted).toEqual([])

    activeThread = {
      slackWorkspaceId: 'T1',
      slackChannelId: 'C1',
      slackThreadTs: '1700000000.000001',
      teamId: 'team-1',
      agentUserId: 'owner-1',
      sessionId: 'sess-1',
      createdBySlackUserId: 'U1',
      origin: 'slack',
      createdAt: new Date(),
      lastActiveAt: new Date(),
    }
    failPost = true

    expect(
      await publishDecisionToSlack({
        sessionId: 'sess-1',
        ownerUserId: 'owner-1',
        request: baseRequest(),
      }),
    ).toBeNull()
    expect(dbUpdates).toEqual([])
  })

  test('reconcileSlackDecisionCards updates Slack cards via chat.update for answered and dismissed outcomes', async () => {
    const request = baseRequest({
      slackMessages: [
        { workspaceId: 'T1', channel: 'C1', ts: '1700.1' },
        { workspaceId: 'T1', channel: 'C1', ts: '1700.1' },
      ],
    })

    await reconcileSlackDecisionCards(request, 'answered')
    await reconcileSlackDecisionCards(request, 'dismissed')

    expect(updated).toHaveLength(2)
    expect(updated[0]).toMatchObject({
      token: 'xoxb-test',
      channel: 'C1',
      ts: '1700.1',
      text: '✓ Answered in Mexerica',
    })
    expect(JSON.stringify(updated[0]?.blocks)).not.toContain('"actions"')
    expect(updated[1]).toMatchObject({
      channel: 'C1',
      ts: '1700.1',
      text: 'Dismissed in Mexerica',
    })

    failUpdate = true
    await reconcileSlackDecisionCards(request, 'answered')
  })
})
