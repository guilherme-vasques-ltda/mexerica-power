import { beforeEach, expect, test } from 'bun:test'

import { chatSettingsProblem, chatSettingsReply, withChatSettings } from './card'
import { editableById } from './catalog'
import { fakeName, memoryProposalStore } from './test-doubles'
import { chatSettingsToolModule, MAX_OPEN_PROPOSALS, PROPOSE_TOOL, READ_TOOL } from './tools'

import type { ChatSettingsToolDeps } from './tools'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const on = { mexericaChatSettings: true }
const ctx: PreviewToolContext = { userId: 'u1', teamId: 't1', sessionId: 'conv-1', locale: 'pt-BR' }
const now = new Date('2026-12-05T12:00:00Z')
let deps: ChatSettingsToolDeps & { store: ReturnType<typeof memoryProposalStore> }

beforeEach(() => {
  deps = {
    store: memoryProposalStore(),
    now: () => now,
    editable: (id) => (id === 'bot.name' ? fakeName({ value: 'Old name' }) : undefined),
  }
})

const handlers = (context: PreviewToolContext = ctx) =>
  chatSettingsToolModule(deps, on).handlers(context)
const payload = (result: unknown) =>
  JSON.parse((result as { content: { text: string }[] }).content[0]!.text) as Record<
    string,
    unknown
  >

test('with the flag off the Bot gets no settings tools', () => {
  const module = chatSettingsToolModule(deps, { mexericaChatSettings: false })

  expect(module.definitions).toHaveLength(0)
  expect(Object.keys(module.handlers(ctx))).toHaveLength(0)
})

test('with the flag on the Bot gets the read and propose tools', () => {
  const names = chatSettingsToolModule(deps, on).definitions.map(
    (entry) => (entry as { name: string }).name,
  )

  expect(names).toEqual([READ_TOOL, PROPOSE_TOOL])
})

test('the tool text says Mexerica Plugins and never the provider', () => {
  const text = JSON.stringify(chatSettingsToolModule(deps, on).definitions)

  expect(text).toContain('Mexerica Plugins')
  expect(text.toLowerCase()).not.toContain('composio')
})

test('reading lists current values and which settings are screen-only', async () => {
  const result = payload(await handlers()[READ_TOOL]!({}))
  const settings = result.settings as Record<string, unknown>[]

  expect(settings.find((entry) => entry.id === 'bot.name')).toMatchObject({
    change: 'propose',
    current: 'Old name',
  })
  expect(settings.find((entry) => entry.id === 'keys')).toMatchObject({ change: 'screen_only' })
})

test('a proposal records before and after for this person and changes nothing', async () => {
  const result = payload(
    await handlers()[PROPOSE_TOOL]!({ setting: 'bot.name', value: 'New name' }),
  )
  const row = deps.store.rows.get(result.proposalId as string)

  expect(result).toMatchObject({ before: 'Old name', after: 'New name' })
  expect(result.next).toContain('mexericaSettings')
  expect(row).toMatchObject({
    forUserId: 'u1',
    sessionId: 'conv-1',
    teamId: 't1',
    status: 'open',
    before: 'Old name',
    after: 'New name',
    expiresAt: new Date(now.getTime() + 10 * 60 * 1000),
  })
})

test('screen-only and unknown settings are refused, with where to change them', async () => {
  const keys = await handlers()[PROPOSE_TOOL]!({ setting: 'keys', value: 'x' })
  const unknown = await handlers()[PROPOSE_TOOL]!({ setting: 'team.delete', value: 'x' })

  expect(keys.isError).toBe(true)
  expect(JSON.stringify(keys)).toContain('only in the app')
  expect(unknown.isError).toBe(true)
  expect(deps.store.rows.size).toBe(0)
})

test('a value equal to the current one is refused', async () => {
  const result = await handlers()[PROPOSE_TOOL]!({ setting: 'bot.name', value: 'Old name' })

  expect(result.isError).toBe(true)
  expect(deps.store.rows.size).toBe(0)
})

test('an automation turn or someone who is not the conversation owner cannot propose', async () => {
  const fromTrigger = await handlers({ ...ctx, turnOrigin: 'trigger' })[PROPOSE_TOOL]!({
    setting: 'bot.name',
    value: 'New',
  })
  const teammate = await handlers({ ...ctx, conversationOwnerUserId: 'owner-2' })[PROPOSE_TOOL]!({
    setting: 'bot.name',
    value: 'New',
  })

  expect(fromTrigger.isError).toBe(true)
  expect(teammate.isError).toBe(true)
  expect(deps.store.rows.size).toBe(0)
})

test('a conversation keeps only a few proposals open at once', async () => {
  for (let index = 0; index < MAX_OPEN_PROPOSALS; index += 1)
    await handlers()[PROPOSE_TOOL]!({ setting: 'bot.name', value: `Name ${String(index)}` })
  const result = await handlers()[PROPOSE_TOOL]!({ setting: 'bot.name', value: 'One more' })

  expect(result.isError).toBe(true)
  expect(deps.store.rows.size).toBe(MAX_OPEN_PROPOSALS)
})

const card = (proposalId: string, extra: Record<string, unknown> = {}) => ({
  category: 'preference',
  question: 'Renomear o Bot?',
  options: ['Autorizar', 'Manter'],
  mexericaSettings: { proposalId },
  ...extra,
})

test('the card draws only an open proposal of this conversation and person', async () => {
  const { proposalId } = payload(
    await handlers()[PROPOSE_TOOL]!({ setting: 'bot.name', value: 'New name' }),
  ) as { proposalId: string }
  const problem = (input: Record<string, unknown>, context = ctx, at = now) =>
    chatSettingsProblem(context, input, deps.store, on, at)

  expect(await problem(card(proposalId))).toBeNull()
  expect(await problem({ question: 'plain' })).toBeNull()
  expect(await problem(card(proposalId), { ...ctx, sessionId: 'conv-2' })).toContain(
    'No such proposal',
  )
  expect(await problem(card(proposalId), { ...ctx, conversationOwnerUserId: 'x' })).toContain(
    'owns',
  )
  expect(await problem(card('64b5f1c2e4b0a1d2c3e4f5ff'))).toContain('No such proposal')
  expect(await problem(card(proposalId), ctx, new Date(now.getTime() + 11 * 60 * 1000))).toContain(
    'no longer open',
  )
  expect(await problem(card(proposalId, { category: 'integration' }))).toContain('preference')
  expect(await problem(card(proposalId, { options: ['Sim'] }))).toContain('two')
  expect(await problem(card(proposalId, { mexericaConnect: {} }))).toContain('mexericaConnect')
  expect(
    await chatSettingsProblem(ctx, card(proposalId), deps.store, { mexericaChatSettings: false }),
  ).toContain('cannot be changed')
})

test('a proposal is shown in one card only', async () => {
  const { proposalId } = payload(
    await handlers()[PROPOSE_TOOL]!({ setting: 'bot.name', value: 'New name' }),
  ) as { proposalId: string }

  expect(await chatSettingsProblem(ctx, card(proposalId), deps.store, on, now)).toBeNull()
  expect(await chatSettingsProblem(ctx, card(proposalId), deps.store, on, now)).toContain(
    'already shows',
  )
})

test('the Bot is told nothing changes until the card is authorized', () => {
  expect(chatSettingsReply(card('64b5f1c2e4b0a1d2c3e4f5ff')).instruction).toContain(
    'Never treat a text answer as authorization',
  )
  expect(chatSettingsReply({ question: 'plain' })).toEqual({})
})

test('request_user_decision takes the field only while the flag is on', () => {
  const tools = { request_user_decision: { inputSchema: undefined } }

  expect(withChatSettings(tools, { mexericaChatSettings: false })).toBe(tools)
})

test('a name is checked, shown and written in one canonical form', () => {
  const name = editableById('bot.name')!

  expect(name.canonical('  Ajudante \n\u2028 de   vendas\u0007 ')).toBe('Ajudante de vendas')
  expect(name.canonical(' \n ')).toBeNull()
  expect(name.canonical('x'.repeat(121))).toBeNull()
})

test('a setting written whole takes one lock, and the name takes no `key`', async () => {
  const withKey = await handlers()[PROPOSE_TOOL]!({
    setting: 'bot.name',
    value: 'New name',
    key: 'other',
  })
  const result = payload(
    await handlers()[PROPOSE_TOOL]!({ setting: 'bot.name', value: 'New name' }),
  )

  expect(JSON.stringify(withKey)).toContain('takes no `key`')
  expect(deps.store.rows.get(result.proposalId as string)?.lock.split('|')).toHaveLength(3)
})
