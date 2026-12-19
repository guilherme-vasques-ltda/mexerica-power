import { beforeEach, describe, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useDb } from '@/lib/test/doubles/db'
import { useSlackAgentBot } from '@/lib/test/doubles/slack-agent-bot'
import { useSlackApi } from '@/lib/test/doubles/slack-api'
import { useSlackInstallations } from '@/lib/test/doubles/slack-installations'
import { brandPayload } from '@/mexerica/brand'

import type { DecisionCardRequest } from './slack-decision-cards'
import type { AgentConversation } from '@/lib/agent/db'
import type { SlackAgentThread, SlackChannelMapping } from '@/lib/slack/agent-bot'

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
let activeBot: { botToken: string; botUserId: string; nuphosTeamId: string; binding: null } | null =
  null
let activeChannelGrant: SlackChannelMapping | null = null
let freshConversation: AgentConversation | null = null
let recordMatchedCount = 1
let markPublishMatchedCount = 1
let failPost = false
let failUpdate = false
let postSeq = 0
let onPostMessage: (() => void) | null = null

useDb({
  db: () => ({
    collection: () => ({
      updateOne: (filter: Record<string, unknown>, update: Record<string, unknown>) => {
        dbUpdates.push({ filter, update })
        const set = update.$set as Record<string, unknown> | undefined

        if (set && 'inputRequests.$.slackPublishPending' in set) {
          return Promise.resolve({ matchedCount: markPublishMatchedCount })
        }
        if ('closedInputRequests.id' in filter) {
          const matched = freshConversation?.closedInputRequests?.some(
            (entry) => entry.id === filter['closedInputRequests.id'],
          )

          return Promise.resolve({ matchedCount: matched ? 1 : 0 })
        }

        return Promise.resolve({ matchedCount: recordMatchedCount })
      },
      findOne: () => Promise.resolve(freshConversation),
    }),
  }),
})
useAgentDb({
  getConversationBySessionId: () => Promise.resolve(freshConversation),
})
useSlackAgentBot({
  getSlackAgentThreadBySessionId: () => Promise.resolve(activeThread),
  getSlackChannelMapping: () => Promise.resolve(activeChannelGrant),
})
useSlackInstallations({
  resolveSlackBotForWorkspace: () => Promise.resolve(activeBot),
})
useSlackApi({
  postSlackMessage: (args) => {
    if (failPost) return Promise.reject(new Error('slack post failed'))
    posted.push(args)
    onPostMessage?.()
    postSeq += 1

    return Promise.resolve({ ok: true, ts: `1700000001.${String(postSeq).padStart(6, '0')}` })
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
  SENSITIVE_DECISION_FALLBACK,
  SENSITIVE_DECISION_TITLE,
  SLACK_BUTTON_TEXT_MAX,
  SLACK_MRKDWN_BLOCK_MAX,
  blocksWithinSlackLimits,
  buildDecisionCardBlocks,
  buildDecisionFallbackText,
  buildResolvedDecisionBlocks,
  buildSlackAnsweredCopy,
  canAnswerInlineInSlack,
  clampEscapedMrkdwn,
  decisionOpenUrl,
  parseDecisionChoiceValue,
  publishDecisionToSlack,
  reconcileSlackDecisionCards,
  refreshSlackDecisionCards,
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

const baseThread = (extra: Partial<SlackAgentThread> = {}): SlackAgentThread => ({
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
  ...extra,
})

beforeEach(() => {
  posted.length = 0
  updated.length = 0
  dbUpdates.length = 0
  activeThread = null
  activeBot = { botToken: 'xoxb-test', botUserId: 'UBOT', nuphosTeamId: 'team-1', binding: null }
  activeChannelGrant = null
  freshConversation = null
  recordMatchedCount = 1
  markPublishMatchedCount = 1
  failPost = false
  failUpdate = false
  onPostMessage = null
})

describe('Slack decision card Block Kit builder', () => {
  test('renders numbered interactive buttons with revision, sanitized mrkdwn, and escaped fallback text', () => {
    const request = baseRequest({
      question: 'Deploy <!channel> & <@U999>?',
      body: 'Check <https://evil.example|spoof> & tradeoffs.',
      options: ['Staging', 'Production', 'Canary'],
      revision: 2,
    })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request }) as {
      type: string
      text?: { text: string }
      elements?: Record<string, unknown>[]
    }[]
    const fallback = buildDecisionFallbackText(request)

    expect(canAnswerInlineInSlack(request, 'sess-1')).toBe(true)
    expect(blocks.map((block) => block.type)).toEqual([
      'section',
      'section',
      'section',
      'section',
      'actions',
      'context',
    ])
    expect(blocks[0]?.text?.text).toContain('&lt;!channel&gt; &amp; &lt;@U999&gt;')
    expect(blocks[0]?.text?.text).not.toContain('<!channel>')
    expect(blocks[0]?.text?.text).toContain('&lt;https://evil.example|spoof&gt;')
    expect(blocks[1]?.text?.text).toBe('*1.* Staging')
    expect(blocks[2]?.text?.text).toBe('*2.* Production')
    expect(blocks[3]?.text?.text).toBe('*3.* Canary')
    expect(fallback).toContain('&lt;!channel&gt; &amp; &lt;@U999&gt;')
    expect(fallback).not.toContain('<!channel>')

    const buttons = blocks[4]?.elements as {
      type: string
      style?: string
      action_id: string
      text: { text: string }
      value: string
    }[]

    expect(buttons).toHaveLength(3)
    expect(buttons[0]?.style).toBe('primary')
    expect(buttons[1]?.style).toBeUndefined()
    expect(buttons.map((b) => b.text.text)).toEqual(['1. Staging', '2. Production', '3. Canary'])
    expect(buttons.map((b) => b.action_id)).toEqual([
      `${DECISION_CHOICE_ACTION_PREFIX}0`,
      `${DECISION_CHOICE_ACTION_PREFIX}1`,
      `${DECISION_CHOICE_ACTION_PREFIX}2`,
    ])
    expect(parseDecisionChoiceValue(buttons[2]?.value ?? '')).toEqual({
      sessionId: 'sess-1',
      requestId: 'req-1',
      optionIndex: 2,
      revision: 2,
    })
  })

  test('always renders full numbered sections for options with >30-char common prefix (<=75 chars) ending in apply vs skip', () => {
    const optA = 'Confirm production migration rollout step — apply'
    const optB = 'Confirm production migration rollout step — skip'

    expect(optA.length).toBeGreaterThan(30)
    expect(optA.length).toBeLessThanOrEqual(SLACK_BUTTON_TEXT_MAX)
    expect(optB.length).toBeGreaterThan(30)
    expect(optB.length).toBeLessThanOrEqual(SLACK_BUTTON_TEXT_MAX)
    const request = baseRequest({ category: 'approval', options: [optA, optB] })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request }) as {
      type: string
      text?: { text: string }
      elements?: { text?: { text: string } }[]
    }[]

    expect(canAnswerInlineInSlack(request, 'sess-1')).toBe(true)
    expect(blocks.map((b) => b.type)).toEqual([
      'section',
      'section',
      'section',
      'actions',
      'context',
    ])
    expect(blocks[1]?.text?.text).toBe(`*1.* ${optA}`)
    expect(blocks[2]?.text?.text).toBe(`*2.* ${optB}`)
    const buttons = blocks[3]?.elements ?? []

    expect(buttons[0]?.text?.text).toBe(`1. ${optA}`)
    expect(buttons[1]?.text?.text).toBe(`2. ${optB}`)
    expect(blocksWithinSlackLimits(blocks)).toBe(true)
  })

  test('falls back to Open in Mexerica when combined option sections overflow Block Kit total budget', () => {
    const chunk = 'Confirm migration step with detailed verification checklist '.repeat(45)

    expect(chunk.length).toBeLessThan(SLACK_MRKDWN_BLOCK_MAX)
    const request = baseRequest({
      options: [`${chunk}A`, `${chunk}B`, `${chunk}C`, `${chunk}D`],
    })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request }) as {
      type: string
      elements?: { action_id?: string }[]
    }[]

    expect(canAnswerInlineInSlack(request, 'sess-1')).toBe(false)
    expect(blocks.find((b) => b.type === 'actions')?.elements?.[0]?.action_id).toBe(
      DECISION_OPEN_ACTION,
    )
  })

  test('renders full untruncated per-option sections when options differ only after 240 chars', () => {
    const sharedPrefix = 'Deploy release with full audit logging and canary validation '.repeat(5)

    expect(sharedPrefix.length).toBeGreaterThan(240)
    const optA = `${sharedPrefix}— target EU-WEST cluster`
    const optB = `${sharedPrefix}— target US-EAST cluster`
    const request = baseRequest({ options: [optA, optB] })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request }) as {
      type: string
      text?: { text: string }
      elements?: { text?: { text: string } }[]
    }[]

    expect(canAnswerInlineInSlack(request, 'sess-1')).toBe(true)
    expect(blocks.map((b) => b.type)).toEqual([
      'section',
      'section',
      'section',
      'actions',
      'context',
    ])
    expect(blocks[1]?.text?.text).toContain('*1.*')
    expect(blocks[1]?.text?.text).toContain('target EU-WEST cluster')
    expect(blocks[2]?.text?.text).toContain('*2.*')
    expect(blocks[2]?.text?.text).toContain('target US-EAST cluster')
    const buttons = blocks[3]?.elements ?? []

    expect(buttons[0]?.text?.text.startsWith('1. ')).toBe(true)
    expect(buttons[1]?.text?.text.startsWith('2. ')).toBe(true)
    expect(buttons[0]?.text?.text).not.toBe(buttons[1]?.text?.text)
    expect(blocksWithinSlackLimits(blocks)).toBe(true)
  })

  test('falls back to Open in Mexerica when brandPayload causes distinct options to converge', () => {
    const request = baseRequest({ options: ['Use Nuphos', 'Use Mexerica'] })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request }) as {
      type: string
      elements?: { action_id?: string }[]
    }[]

    expect(canAnswerInlineInSlack(request, 'sess-1')).toBe(false)
    expect(blocks.find((b) => b.type === 'actions')?.elements?.[0]?.action_id).toBe(
      DECISION_OPEN_ACTION,
    )
  })

  test('falls back to Open in Mexerica when full option text cannot fit within Slack block limits', () => {
    const hugeOption = `Option ${'&<>'.repeat(400)}`
    const request = baseRequest({ options: [hugeOption, 'Short fallback'] })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request }) as {
      type: string
      elements?: { action_id?: string }[]
    }[]

    expect(canAnswerInlineInSlack(request, 'sess-1')).toBe(false)
    expect(blocks.find((b) => b.type === 'actions')?.elements?.[0]?.action_id).toBe(
      DECISION_OPEN_ACTION,
    )
  })

  test('keeps every section and button within Slack limits even after brandPayload expands Nuphos', () => {
    const repeatedBrand = 'Nuphos '.repeat(450)
    const longBrandOption = `Nuphos `.repeat(20)
    const request = baseRequest({
      question: repeatedBrand.slice(0, 300),
      body: repeatedBrand.slice(0, 1200),
      options: [longBrandOption, `${longBrandOption} variant B`],
    })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request })
    const branded = brandPayload(blocks) as {
      type: string
      text?: { text: string }
      elements?: { text?: { text?: string } | string }[]
    }[]
    const brandedFallback = brandPayload(buildDecisionFallbackText(request))

    expect(blocksWithinSlackLimits(blocks)).toBe(true)
    expect(brandedFallback.length).toBeLessThanOrEqual(SLACK_MRKDWN_BLOCK_MAX)
    for (const block of branded) {
      if (block.type === 'section') {
        expect((block.text?.text ?? '').length).toBeLessThanOrEqual(SLACK_MRKDWN_BLOCK_MAX)
      }
      if (block.type === 'actions') {
        for (const el of block.elements ?? []) {
          const label = typeof el.text === 'object' ? (el.text.text ?? '') : ''

          expect(label.length).toBeLessThanOrEqual(SLACK_BUTTON_TEXT_MAX)
        }
      }
    }
    expect(clampEscapedMrkdwn(`${'a'.repeat(2997)}&amp;`, 3000)).toBe(`${'a'.repeat(2997)}…`)
  })

  test('renders Slack answered choice in dedicated plain_text block isolated from mrkdwn', () => {
    const copy = buildSlackAnsweredCopy('USLACK1', '*bold*\n> spoofed quote <!here> on Nuphos')
    const blocks = buildResolvedDecisionBlocks({
      question: 'Deploy target?',
      statusText: copy.statusText,
      chosenOption: copy.chosenOption,
    }) as { type: string; text?: { type: string; text: string; emoji?: boolean } }[]

    expect(blocks).toHaveLength(2)
    expect(blocks[0]?.text?.type).toBe('mrkdwn')
    expect(blocks[0]?.text?.text).toContain('✓ Answered in Slack by <@USLACK1>')
    expect(blocks[0]?.text?.text).not.toContain('spoofed quote')
    expect(blocks[1]?.text).toEqual({
      type: 'plain_text',
      text: '*bold*\n> spoofed quote <!here> on Mexerica',
      emoji: true,
    })
    expect(copy.fallbackText).not.toContain('<!here>')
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

  test('credential and secret cards never leak question, secretName, fields, site, or body', () => {
    const request = baseRequest({
      category: 'credential',
      question: 'Enter STRIPE_LIVE_SECRET for billing.internal.corp',
      body: 'Paste the secret key for production billing',
      secretName: 'STRIPE_LIVE_SECRET',
      fields: [{ name: 'API_KEY', label: 'Secret API Key' }],
      site: 'dashboard.stripe.com',
      options: ['Done', 'Skip'],
    })
    const blocks = buildDecisionCardBlocks({ sessionId: 'sess-1', teamId: 'team-1', request })
    const fallback = buildDecisionFallbackText(request)
    const resolved = buildResolvedDecisionBlocks({
      question: request.question,
      sensitive: true,
      statusText: '✓ Answered in Mexerica',
    })
    const serialized = `${JSON.stringify(blocks)}\n${fallback}\n${JSON.stringify(resolved)}`

    expect(canAnswerInlineInSlack(request, 'sess-1')).toBe(false)
    expect(serialized).not.toContain('STRIPE_LIVE_SECRET')
    expect(serialized).not.toContain('billing.internal.corp')
    expect(serialized).not.toContain('API_KEY')
    expect(serialized).not.toContain('dashboard.stripe.com')
    expect(serialized).not.toContain('production billing')
    expect(fallback).toBe(SENSITIVE_DECISION_FALLBACK)
    expect(JSON.stringify(blocks)).toContain(SENSITIVE_DECISION_TITLE)
    expect(JSON.stringify(resolved)).toContain(SENSITIVE_DECISION_TITLE)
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

  test('parseDecisionChoiceValue rejects missing/invalid revision, negative, or oversized payloads', () => {
    expect(parseDecisionChoiceValue('')).toBeNull()
    expect(parseDecisionChoiceValue('not-json')).toBeNull()
    expect(
      parseDecisionChoiceValue(JSON.stringify({ sessionId: 's', requestId: 'r', optionIndex: 0 })),
    ).toBeNull()
    expect(
      parseDecisionChoiceValue(
        JSON.stringify({ sessionId: 's', requestId: 'r', optionIndex: 0, revision: -1 }),
      ),
    ).toBeNull()
    expect(
      parseDecisionChoiceValue(
        JSON.stringify({ sessionId: 's', requestId: 'r', optionIndex: 1.5, revision: 0 }),
      ),
    ).toBeNull()
    expect(parseDecisionChoiceValue('x'.repeat(2001))).toBeNull()
  })
})

describe('Slack decision card publishing, grant enforcement, and reconciliation', () => {
  test('posts card to bound Slack thread and records message ref with teamId, threadTs, and revision guard', async () => {
    activeThread = baseThread()
    freshConversation = {
      sessionId: 'sess-1',
      userId: 'owner-1',
      teamId: 'team-1',
      inputRequests: [baseRequest()],
      closedInputRequests: [],
    } as unknown as AgentConversation

    const ref = await publishDecisionToSlack({
      sessionId: 'sess-1',
      ownerUserId: 'owner-1',
      teamId: 'team-1',
      request: baseRequest(),
    })

    expect(ref).toMatchObject({
      workspaceId: 'T1',
      channel: 'C1',
      threadTs: '1700000000.000001',
      teamId: 'team-1',
    })
    expect(posted).toHaveLength(1)
    expect(dbUpdates[0]?.update).toEqual({
      $set: { 'inputRequests.$.slackPublishPending': true },
    })
    expect(dbUpdates[1]?.filter).toEqual({
      sessionId: 'sess-1',
      userId: 'owner-1',
      inputRequests: {
        $elemMatch: {
          id: 'req-1',
          status: 'open',
          $or: [{ revision: 0 }, { revision: { $exists: false } }],
        },
      },
    })

    posted.length = 0
    markPublishMatchedCount = 0
    expect(
      await publishDecisionToSlack({
        sessionId: 'sess-1',
        ownerUserId: 'owner-1',
        teamId: 'team-1',
        request: baseRequest(),
      }),
    ).toBeNull()
    expect(posted).toEqual([])
  })

  test('blocks publishing when cross-workspace channel grant is revoked, and allows active grant', async () => {
    activeThread = baseThread({ teamId: 'team-guest' })
    freshConversation = {
      sessionId: 'sess-1',
      userId: 'owner-1',
      teamId: 'team-guest',
      inputRequests: [baseRequest()],
      closedInputRequests: [],
    } as unknown as AgentConversation
    activeBot = {
      botToken: 'xoxb-host',
      botUserId: 'UBOT',
      nuphosTeamId: 'team-host',
      binding: null,
    }
    activeChannelGrant = null

    expect(
      await publishDecisionToSlack({
        sessionId: 'sess-1',
        ownerUserId: 'owner-1',
        teamId: 'team-guest',
        request: baseRequest(),
      }),
    ).toBeNull()
    expect(posted).toEqual([])

    activeChannelGrant = {
      slackWorkspaceId: 'T1',
      slackChannelId: 'C1',
      teamId: 'team-guest',
      enabled: true,
      createdBy: 'admin',
      createdAt: new Date(),
      updatedAt: new Date(),
    }

    expect(
      await publishDecisionToSlack({
        sessionId: 'sess-1',
        ownerUserId: 'owner-1',
        teamId: 'team-guest',
        request: baseRequest(),
      }),
    ).not.toBeNull()
    expect(posted).toHaveLength(1)
  })

  test('reconcileSlackDecisionCards and orphan repair fail closed when channel grant is revoked', async () => {
    activeBot = {
      botToken: 'xoxb-host',
      botUserId: 'UBOT',
      nuphosTeamId: 'team-host',
      binding: null,
    }
    activeChannelGrant = null

    await reconcileSlackDecisionCards(
      {
        id: 'req-revoked',
        sessionId: 'sess-revoked',
        ownerUserId: 'owner-1',
        teamId: 'team-guest',
        question: 'Deploy?',
        slackMessages: [
          { workspaceId: 'T1', channel: 'C1', ts: '1700.revoked', teamId: 'team-guest' },
        ],
      },
      { source: 'mexerica', kind: 'answered' },
    )
    expect(updated).toEqual([])

    activeThread = baseThread({ teamId: 'team-guest' })
    activeChannelGrant = {
      slackWorkspaceId: 'T1',
      slackChannelId: 'C1',
      teamId: 'team-guest',
      enabled: true,
      createdBy: 'admin',
      createdAt: new Date(),
      updatedAt: new Date(),
    }
    recordMatchedCount = 0
    freshConversation = {
      sessionId: 'sess-1',
      userId: 'owner-1',
      teamId: 'team-guest',
      inputRequests: [baseRequest()],
      closedInputRequests: [],
    } as unknown as AgentConversation
    onPostMessage = () => {
      activeChannelGrant = null
      freshConversation = {
        sessionId: 'sess-1',
        userId: 'owner-1',
        teamId: 'team-guest',
        inputRequests: [],
        closedInputRequests: [{ id: 'req-1', question: 'Deploy target?', outcome: 'answered' }],
      } as unknown as AgentConversation
    }

    expect(
      await publishDecisionToSlack({
        sessionId: 'sess-1',
        ownerUserId: 'owner-1',
        teamId: 'team-guest',
        request: baseRequest(),
      }),
    ).toBeNull()
    expect(posted).toHaveLength(1)
    expect(updated).toEqual([])
  })

  test('reconciles immediately and records closed ref if request closes while chat.postMessage is in flight', async () => {
    activeThread = baseThread()
    recordMatchedCount = 0
    freshConversation = {
      sessionId: 'sess-1',
      userId: 'owner-1',
      teamId: 'team-1',
      inputRequests: [baseRequest()],
      closedInputRequests: [],
    } as unknown as AgentConversation
    onPostMessage = () => {
      freshConversation = {
        sessionId: 'sess-1',
        userId: 'owner-1',
        teamId: 'team-1',
        inputRequests: [],
        closedInputRequests: [
          {
            id: 'req-1',
            question: 'Deploy target?',
            outcome: 'answered',
            resolution: { source: 'mexerica', kind: 'dismissed' },
          },
        ],
      } as unknown as AgentConversation
    }

    const ref = await publishDecisionToSlack({
      sessionId: 'sess-1',
      ownerUserId: 'owner-1',
      teamId: 'team-1',
      request: baseRequest(),
    })

    expect(ref).toBeNull()
    expect(posted).toHaveLength(1)
    expect(updated).toHaveLength(1)
    expect(updated[0]?.text).toBe('Dismissed in Mexerica')
    expect(dbUpdates[2]?.filter).toEqual({
      sessionId: 'sess-1',
      userId: 'owner-1',
      'closedInputRequests.id': 'req-1',
    })
  })

  test('refreshSlackDecisionCards updates open cards and never overwrites a card already closed', async () => {
    activeThread = baseThread()
    const cardRef = {
      workspaceId: 'T1',
      channel: 'C1',
      ts: '1700.refresh-1',
      threadTs: '1700.1',
      teamId: 'team-1',
    }

    freshConversation = {
      sessionId: 'sess-1',
      userId: 'owner-1',
      teamId: 'team-1',
      inputRequests: [
        baseRequest({
          question: 'Updated question?',
          options: ['Option X', 'Option Y'],
          revision: 1,
          slackMessages: [cardRef],
        }),
      ],
    } as unknown as AgentConversation

    await refreshSlackDecisionCards({
      sessionId: 'sess-1',
      ownerUserId: 'owner-1',
      teamId: 'team-1',
      requestId: 'req-1',
    })

    expect(updated).toHaveLength(1)
    expect(updated[0]?.text).toBe('Decision needed: Updated question?')
    const refreshedActions = (
      updated[0]?.blocks as { type: string; elements?: { value: string }[] }[]
    ).find((block) => block.type === 'actions')

    expect(parseDecisionChoiceValue(refreshedActions?.elements?.[0]?.value ?? '')?.revision).toBe(1)

    updated.length = 0
    freshConversation = {
      sessionId: 'sess-1',
      userId: 'owner-1',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-1',
          question: 'Updated question?',
          outcome: 'answered',
          resolution: { source: 'mexerica', kind: 'answered' },
          slackMessages: [cardRef],
        },
      ],
    } as unknown as AgentConversation
    await reconcileSlackDecisionCards(
      {
        id: 'req-1',
        sessionId: 'sess-1',
        ownerUserId: 'owner-1',
        teamId: 'team-1',
        question: 'Updated question?',
        slackMessages: [cardRef],
      },
      { source: 'mexerica', kind: 'answered' },
    )
    expect(updated).toHaveLength(1)

    updated.length = 0
    await refreshSlackDecisionCards({
      sessionId: 'sess-1',
      ownerUserId: 'owner-1',
      teamId: 'team-1',
      requestId: 'req-1',
    })
    expect(updated).toEqual([])
  })

  test('reconcileSlackDecisionCards updates Slack cards for answered, dismissed, and expired outcomes', async () => {
    freshConversation = {
      sessionId: 'sess-1',
      userId: 'owner-1',
      teamId: 'team-1',
      inputRequests: [],
      closedInputRequests: [],
    } as unknown as AgentConversation
    const request = {
      id: 'req-1',
      sessionId: 'sess-1',
      ownerUserId: 'owner-1',
      teamId: 'team-1',
      question: 'Deploy target?',
      slackMessages: [
        { workspaceId: 'T1', channel: 'C1', ts: '1700.reconcile-1', teamId: 'team-1' },
        { workspaceId: 'T1', channel: 'C1', ts: '1700.reconcile-1', teamId: 'team-1' },
      ],
    }

    await reconcileSlackDecisionCards(request, { source: 'mexerica', kind: 'answered' })
    await reconcileSlackDecisionCards(request, { source: 'mexerica', kind: 'dismissed' })
    await reconcileSlackDecisionCards(request, { source: 'mexerica', kind: 'expired' })

    expect(updated.map((u) => u.text)).toEqual([
      '✓ Answered in Mexerica',
      'Dismissed in Mexerica',
      'Expired in Mexerica',
    ])
    expect(JSON.stringify(updated[0]?.blocks)).not.toContain('"actions"')

    failUpdate = true
    await reconcileSlackDecisionCards(request, { source: 'mexerica', kind: 'answered' })
  })
})
