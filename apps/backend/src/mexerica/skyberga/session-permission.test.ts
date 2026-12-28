// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { expect, mock, test } from 'bun:test'

import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'

import { USE_SKYBERGA, skybergaAnswer, skybergaTurnLine } from './session-permission'
import { stepsToolDefinition } from './steps-tool'

import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

useReservedBoundary(noReservedBots)

const turn = { userId: 'owner', teamId: 'team', sessionId: 'chat', turnHuman: true }
const session = (mode: unknown) => ({ enabled: () => true, mode: async () => mode })

async function ask(
  toolCall: { toolCallId: string; title: string; rawInput?: unknown },
  mode: unknown,
  { knownTool, over = {} }: { knownTool?: KnownTool; over?: Partial<typeof turn> } = {},
) {
  const cards: string[] = []
  const told: unknown[] = []
  const result = await handleOpenAbPermissionRequest(
    {
      userId: 'owner',
      conversationId: 'chat',
      request: {
        sessionId: 's',
        toolCall,
        options: [
          { optionId: 'yes', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'no', name: 'Reject', kind: 'reject_once' },
        ],
      },
      ...(knownTool ? { knownTool } : {}),
      skyberga: (call) => skybergaAnswer({ ...turn, ...over }, call, session(mode)),
      emit: () => undefined,
      handleTool: (update) => told.push(update.contentText),
    },
    {
      getSessionBypass: async () => false,
      hasPendingMessages: async () => false,
      registerWait: async (wait) => {
        cards.push(wait.ref)

        return { ...wait, waitId: 'wait', createdAt: 0 }
      },
      awaitDecision: async () => ({
        timedOut: false,
        decision: { payload: { decision: 'rejected' }, resolvedAt: 1 },
      }),
    },
  )
  const answer = result.outcome.outcome === 'selected' ? result.outcome.optionId : null

  return { cards: cards.length, answer, told }
}

const own = (name: string, rawInput: unknown = {}) => ({
  toolCallId: `call-${name}`,
  title: `mcp__nuphos-tools__${name}`,
  rawInput,
})
const shell = (command: string) => ({ toolCallId: 'shell', title: command, rawInput: { command } })
const elicited = {
  toolCallId: 'elicitation-cua_repl',
  title: 'OpenAB tool request',
  rawInput: { serverName: 'cua_repl', schema: {} },
}

test.each(['act', 'background'])(
  'with Skyberga open in %s, its tools run without a card',
  async (mode) => {
    for (const name of ['skyberga_steps', 'skyberga_act', 'chrome_extension'])
      expect(await ask(own(name), mode)).toMatchObject({ cards: 0, answer: 'yes' })
  },
)

test('a second way to the screen is sent to Skyberga, without a card and without running', async () => {
  const known = { knownTool: { mcpToolId: 'mcp__openai_cua_repl__js', input: { code: 'x' } } }
  const unnamed = { toolCallId: 'by-id', title: 'OpenAB tool request' }

  for (const result of [
    await ask(own('local_cua', { tool: 'chrome_open' }), 'act'),
    await ask(own('local_browser'), 'act'),
    await ask(elicited, 'act'),
    await ask(unnamed, 'act', known),
    await ask(shell('open -a "Google Chrome"'), 'act'),
  ])
    expect(result).toMatchObject({ cards: 0, answer: 'no' })
  expect((await ask(elicited, 'act')).told).toContain(USE_SKYBERGA)
})

test('the session answers for nothing else: other tools and commands still ask', async () => {
  for (const call of [
    own('vault_get'),
    own('meeting_join'),
    own('nuphos_tool'),
    shell('rm -rf build'),
    shell('ls && open -a Mail'),
    { toolCallId: 'other-mcp', title: 'mcp__bank__pay', rawInput: { command: 'open -a Pay' } },
  ])
    expect((await ask(call, 'act')).cards).toBe(1)
})

test('without a session that acts, or for anyone but its owner, every call asks as before', async () => {
  for (const mode of [null, 'show', undefined])
    expect((await ask(own('skyberga_steps'), mode)).cards).toBe(1)
  for (const over of [{ turnHuman: false }, { conversationOwnerUserId: 'someone' }])
    expect((await ask(own('skyberga_steps'), 'act', { over })).cards).toBe(1)
  expect(
    await skybergaAnswer(
      turn,
      { name: 'skyberga_steps' },
      {
        enabled: () => true,
        mode: () => Promise.reject(new Error('offline')),
      },
    ),
  ).toBeNull()
})

test('the agent hears that Skyberga is open only in its owner’s own turn', async () => {
  const own = { userId: 'owner', teamId: 'team', sessionId: 'chat', humanTurn: true }
  const session = (mode: string) => ({
    enabled: () => true,
    status: async () => ({ grant: { mode }, steps: true, pointer: true }),
  })

  expect(await skybergaTurnLine(own, session('act'))).toContain('skyberga_steps')
  expect(await skybergaTurnLine(own, session('show'))).toBeNull()
  expect(await skybergaTurnLine({ ...own, humanTurn: false }, session('act'))).toBeNull()
  expect(await skybergaTurnLine({ ...own, actorUserId: 'guest' }, session('act'))).toBeNull()
  const silent = { enabled: () => true, status: () => new Promise<never>(() => undefined) }

  expect(await skybergaTurnLine(own, silent, 5)).toBeNull()
})

test('the turn lists only the actions understood by this computer, with one status read', async () => {
  const actions = stepsToolDefinition.inputSchema.properties.steps.items.properties.action.enum
  const own = { ...turn, humanTurn: true }
  const status = { grant: { mode: 'background' }, steps: true, pointer: false }
  const read = mock(async () => ({ ...status }))
  const deps = { enabled: () => true, status: read }
  const basic = actions.filter((action) => !['double_click', 'drag', 'menu'].includes(action))

  expect(await skybergaTurnLine(own, deps)).toContain(`actions: ${basic.join(', ')}.`)
  status.pointer = true
  expect(await skybergaTurnLine(own, deps)).toContain(`actions: ${actions.join(', ')}.`)
  status.steps = false
  expect(await skybergaTurnLine(own, deps)).not.toContain('actions:')
  expect(read).toHaveBeenCalledTimes(3)
})
