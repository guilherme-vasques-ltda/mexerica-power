import { describe, expect, test } from 'bun:test'

import { getSystemPrompt } from '@/lib/agent/system-prompt'
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { toolModulesForRuntime } from '@/lib/claude-code-preview/preview-tools/index'
import { toolResult } from '@/lib/mcp/protocol'

import { BRAND_NAME } from './brand'
import { brandForModel, brandModules, brandSurface } from './model-brand'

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
