import { describe, expect, test } from 'bun:test'

import { getSystemPrompt } from '@/lib/agent/system-prompt'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { toolModulesForRuntime } from '@/lib/claude-code-preview/preview-tools/index'
import { toolResult } from '@/lib/mcp/protocol'
import { renderAttributedMessage } from '@/lib/agent/message-metadata'
import { systemSender } from '@/lib/agent/message-system-sender'
import { backgroundWorkNotice } from '@/lib/claude-code-preview/background-work'
import { withPageContext } from '@/lib/claude-code-preview/preview-prompt'
import { resumeMessage } from '@/routes/agent/chat-preview-prepare'

import { BRAND_NAME } from './brand'
import {
  brandForModel,
  brandInstructionsUpdate,
  brandModules,
  brandPreparedTurn,
  brandSurface,
  brandSystemPrompt,
  brandTurnForModel,
} from './model-brand'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'

describe('brandForModel', () => {
  test('names the product from the brand and keeps every identifier', () => {
    expect(
      brandForModel(
        'You are the Nuphos Agent. Nuphos’s tools: `nuphos-tools`, <nuphos_message_metadata>, ' +
          'source=nuphos, NUPHOS_TOKEN, Nuphos_x, Nuphos-managed.',
      ),
    ).toBe(
      `You are the ${BRAND_NAME} Agent. ${BRAND_NAME}’s tools: \`nuphos-tools\`, ` +
        '<nuphos_message_metadata>, source=nuphos, NUPHOS_TOKEN, Nuphos_x, ' +
        `${BRAND_NAME}-managed.`,
    )
  })

  test("passes people's own instructions through untouched", () => {
    const own =
      '<nuphos_instructions>\nThe user and their team configured these standing instructions in Nuphos. Follow them.\n\nCompare with Nuphos before replying.\n</nuphos_instructions>'
    const bot = '<nuphos_bot_identity>\nYou are "Nuphos fan", a Bot.\n</nuphos_bot_identity>'

    const ownBranded = own.replace('instructions in Nuphos.', 'instructions in ' + BRAND_NAME + '.')

    expect(brandForModel<string>(`Nuphos rules.\n\n${own}\n\n${bot}\n\nNuphos links.`)).toBe(
      `${BRAND_NAME} rules.\n\n${ownBranded}\n\n${bot}\n\n${BRAND_NAME} links.`,
    )
    expect(brandForModel(undefined)).toBeUndefined()
  })

  test('leaves no product name from the origin in the base prompt', async () => {
    const { prompt } = await getSystemPrompt('en-US')
    const branded = brandForModel(prompt)

    expect(prompt).toContain('You are the Nuphos Agent')
    expect(branded).toContain(`You are the ${BRAND_NAME} Agent`)
    expect(branded).not.toMatch(/\bNuphos\b(?!_)/u)
    expect(branded.replaceAll(BRAND_NAME, 'Nuphos')).toBe(prompt)
  })
})

test('an MCP surface reaches the model branded, tool names and identifiers untouched', () => {
  const surface = brandSurface({
    serverName: 'nuphos-tools',
    instructions: "Nuphos's native tools; call nuphos_list_teams first.",
    toolDefinitions: [
      {
        name: 'channel_post',
        description: 'Post in a Nuphos channel.',
        inputSchema: {
          type: 'object',
          properties: { channel: { type: 'string', description: 'The Nuphos channel id.' } },
        },
      },
    ],
  })

  expect(surface.serverName).toBe('nuphos-tools')
  expect(surface.instructions).toBe(`${BRAND_NAME}'s native tools; call nuphos_list_teams first.`)
  expect(surface.toolDefinitions).toEqual([
    {
      name: 'channel_post',
      description: `Post in a ${BRAND_NAME} channel.`,
      inputSchema: {
        type: 'object',
        properties: { channel: { type: 'string', description: `The ${BRAND_NAME} channel id.` } },
      },
    },
  ])
})

test("the Antigravity dispatcher answers a tool's schema branded", async () => {
  const channel: PreviewToolModule = {
    definitions: [{ name: 'channel_post', description: 'Post in a Nuphos channel.' }],
    handlers: () => ({ channel_post: () => Promise.resolve(toolResult({ ok: true })) }),
  }
  const [dispatcher] = toolModulesForRuntime(brandModules([channel]), 'antigravity')
  const dispatch = dispatcher!.handlers({} as PreviewToolContext)[DISPATCH_TOOL]!

  expect(await dispatch({ tool: 'channel_post' })).toMatchObject({
    structuredContent: { name: 'channel_post', description: `Post in a ${BRAND_NAME} channel.` },
  })
})

test('addresses and field values keep the word as it is', () => {
  const lines = [
    '- integrationId=1; label=Nuphos QA; baseUrl=https://sonar.example.com/Nuphos/api',
    '- roleArn=arn:aws:iam::123456789012:role/Build+Nuphos-Read; accountLabel=prod',
    'Open https://example.com/~Nuphos or Nuphos.example.com, then role/Nuphos.',
    'Use the Nuphos-bound account (Nuphos) as in Nuphos: done.',
  ].join('\n')

  expect(brandForModel(lines)).toBe(
    [
      '- integrationId=1; label=Nuphos QA; baseUrl=https://sonar.example.com/Nuphos/api',
      '- roleArn=arn:aws:iam::123456789012:role/Build+Nuphos-Read; accountLabel=prod',
      'Open https://example.com/~Nuphos or Nuphos.example.com, then role/Nuphos.',
      `Use the ${BRAND_NAME}-bound account (${BRAND_NAME}) as in ${BRAND_NAME}: done.`,
    ].join('\n'),
  )
})

// The origin's name as the model would read it: identifiers (`nuphos-tools`, `<nuphos_…>`,
// `nuphos:decision`, NUPHOS_*) are lower case, snake case or prefixed and do not match.
const ORIGIN_NAME = /\bNuphos\b(?![_-])/u
const ORIGIN_POSITIONING = /Grok Bot alternative|Zeabur/u

describe('brandSystemPrompt', () => {
  test('opens with what Mexerica is, without the origin positioning', async () => {
    const { prompt } = await getSystemPrompt('en-US')
    const branded = brandSystemPrompt(prompt)

    expect(prompt).toContain('Nuphos is the open source Grok Bot alternative')
    expect(prompt).toContain('# Nuphos ≠ Zeabur')
    expect(branded).toStartWith(
      `You are the ${BRAND_NAME} Agent. ${BRAND_NAME} is an open source (Apache-2.0) workspace`,
    )
    expect(branded).toContain(' Skills, integrations, and memory are shared across the team.')
    expect(branded).toContain('# Never self-limit')
    expect(branded).not.toMatch(ORIGIN_NAME)
    expect(branded).not.toMatch(ORIGIN_POSITIONING)
    expect(brandSystemPrompt(undefined)).toBeUndefined()
  })
})

const sentAt = new Date(0).toISOString()
const agentSender = (displayName: string) => ({
  version: 1,
  sender: { type: 'agent', id: 'child-session', displayName },
  source: 'agent.thread',
  sourceSessionId: 'child-session',
  sentAt,
})
/** Every kind of message the server wakes an agent with, as the model's prompt renders it. */
const WAKES: Record<string, unknown> = {
  decisionAnswer: systemSender('nuphos:decision', 'Nuphos'),
  botOnboarding: systemSender('nuphos:bot-onboarding', 'Nuphos'),
  serverNotice: systemSender('nuphos', 'Nuphos', '/teams/t/agent/s'),
  reminder: systemSender('reminder:r1', 'Reminder'),
  scheduledWork: systemSender('scheduled-work:w1', 'Scheduled work'),
  trigger: systemSender('trigger:t1', 'Trigger'),
  channelNotice: systemSender('channel:c1', 'Channel'),
  taskReport: agentSender('Tarefa filha'),
  untitledAgent: agentSender('Nuphos agent'),
  unattested: {
    version: 1,
    source: 'slack',
    sender: { type: 'user', id: 'u', displayName: 'Ana' },
    unattested: true,
    sentAt,
  },
}

describe('brandTurnForModel', () => {
  test('names the product in what the server writes on every wake', () => {
    for (const [kind, metadata] of Object.entries(WAKES)) {
      const raw = renderAttributedMessage(kind, 'New messages in a Nuphos channel', metadata)
      const branded = brandTurnForModel(raw)

      expect({ kind, origin: ORIGIN_NAME.test(raw) }).toEqual({ kind, origin: true })
      expect({ kind, branded }).toEqual({ kind, branded: expect.not.stringMatching(ORIGIN_NAME) })
      const json = /<nuphos_message_metadata>\n(.*)\n<\/nuphos_message_metadata>/u.exec(branded)

      if (json) expect(() => JSON.parse(json[1]!) as unknown).not.toThrow()
    }
  })

  test("keeps people's names and words as they wrote them", () => {
    const person = {
      version: 1,
      source: 'nuphos',
      sender: { type: 'user', id: 'u', displayName: 'Nuphos fan' },
      sentAt,
    }
    const raw = renderAttributedMessage('m', 'Compare it with Nuphos, please.', person)

    expect(brandTurnForModel(raw)).toBe(raw)
    expect(
      brandTurnForModel(renderAttributedMessage('m', 'hi', agentSender('Nuphos fan'))),
    ).toContain('"displayName":"Nuphos fan"')
  })

  test('names the product in resumes, lost-runtime notices and page context', async () => {
    const page = await withPageContext(undefined, { currentUrl: '/teams/t/clusters/c1' })
    const texts = [
      ...(['permission-decision', 'approval-decision', 'client-tool'] as const).map(
        (reason) => resumeMessage({ reason }) ?? '',
      ),
      backgroundWorkNotice(true),
      backgroundWorkNotice(false),
    ]

    expect(page).toMatch(ORIGIN_NAME)
    expect(brandForModel(page)).not.toMatch(ORIGIN_NAME)
    for (const text of texts) expect(brandTurnForModel(text)).not.toMatch(ORIGIN_NAME)
    expect(brandTurnForModel(undefined)).toBeUndefined()
  })

  test('a prepared turn reaches the model branded', () => {
    const lead = renderAttributedMessage('m', '', WAKES.decisionAnswer)
    const turn = brandPreparedTurn({
      message: lead,
      text: 'The permission proposal you were waiting on has been decided in Nuphos.',
      freshSessionMessage: (uncertain?: boolean) => `${backgroundWorkNotice(!!uncertain)}\n${lead}`,
      carried: [],
    })

    for (const text of [turn.message, turn.text, turn.freshSessionMessage(true)])
      expect(text).not.toMatch(ORIGIN_NAME)
    expect(turn.carried).toEqual([])
    expect(brandPreparedTurn({ message: 'first prompt' })).toEqual({ message: 'first prompt' })
  })
})

test('a standing-instructions update names the product and keeps what people wrote', () => {
  const update = brandInstructionsUpdate({
    text:
      '<nuphos_instructions_update>\n\nYour standing Nuphos instructions changed after this session started.\n\n' +
      '<nuphos_instructions>\nThe user and their team configured these standing instructions in Nuphos. Follow them.\n\nCompare with Nuphos.\n</nuphos_instructions>',
    given: () => Promise.resolve(),
  })

  expect(update.text).toContain(`Your standing ${BRAND_NAME} instructions changed`)
  expect(update.text).toContain(`standing instructions in ${BRAND_NAME}.`)
  expect(update.text).toContain('Compare with Nuphos.')
})
