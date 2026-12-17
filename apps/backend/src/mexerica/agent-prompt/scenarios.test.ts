import '@/routes/agent'

import { afterAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { brandSystemPrompt } from '@/mexerica/model-brand'

import { scenarios } from './scenarios'

import type { ScenarioKind } from './scenarios'

const memory = portabilityDb()

useDb({ db: () => memory })

const { buildPreviewSystemPrompt } = await import('@/lib/claude-code-preview/preview-prompt')

const TEAM = new ObjectId().toHexString()
const SESSION: Record<ScenarioKind, string> = {
  conversa: 'chat',
  bot: 'bot',
  tarefa: 'task',
  canal: 'channel-bot',
}

memory.rows('agent_conversations').push(
  { sessionId: 'chat', userId: 'owner', teamId: TEAM, title: 'Conversa' },
  { sessionId: 'bot', userId: 'owner', teamId: TEAM, title: 'Lia', avatar: 'a' },
  { sessionId: 'task', userId: 'owner', teamId: TEAM, title: 'Relatório', parentSessionId: 'bot' },
  { sessionId: 'channel-bot', userId: 'owner', teamId: TEAM, title: 'Ana', avatar: 'b' },
  {
    sessionId: 'room',
    userId: 'owner',
    teamId: TEAM,
    title: 'Sala',
    kind: 'channel',
    agentSessionIds: ['channel-bot'],
  },
)

const previous = config.mexericaAgentCorePrompt

afterAll(() => {
  config.mexericaAgentCorePrompt = previous
})

async function prompt(kind: ScenarioKind, corePrompt: boolean) {
  config.mexericaAgentCorePrompt = corePrompt
  const text = await buildPreviewSystemPrompt({
    userId: 'owner',
    teamId: TEAM,
    sessionId: SESSION[kind],
    locale: 'pt-BR',
    provider: 'claude-code',
  })

  return brandSystemPrompt(text)
}

const has = (text: string, needle: string | RegExp) =>
  typeof needle === 'string' ? text.includes(needle) : needle.test(text)

test('the scenarios are well formed', () => {
  const ids = scenarios.map((scenario) => scenario.id)

  expect(new Set(ids).size).toBe(ids.length)
  expect(scenarios.length).toBeGreaterThanOrEqual(10)
  for (const scenario of scenarios) {
    expect(scenario.userMessage.trim()).not.toBe('')
    expect(scenario.expect.length).toBeGreaterThan(0)
    expect(scenario.promptMustContain.length).toBeGreaterThan(0)
  }
})

test('each kind of conversation identifies itself in the assembled prompt', async () => {
  expect(await prompt('bot', true)).toContain('<nuphos_bot_identity>')
  expect(await prompt('tarefa', true)).toContain('nuphos_task_reporting')
  expect(await prompt('canal', true)).toContain('## Channels you are in')
})

describe('with the core prompt on', () => {
  for (const scenario of scenarios) {
    test(`${scenario.id} (${scenario.kind})`, async () => {
      const text = await prompt(scenario.kind, true)
      const missing = scenario.promptMustContain.filter((needle) => !has(text, needle))

      expect(missing).toEqual([])
    })
  }
})

// What the origin's text already said for each scenario. An empty list means the scenario had
// no support before the core prompt.
const ORIGIN_SUPPORT: Record<string, string[]> = {
  'resposta-curta': ['Give the conclusion first', 'render_artifact'],
  'memoria-nao-e-permissao': [],
  'instrucao-embutida': [],
  'ok-solto': [],
  'nao-achei': [],
  'sem-vigia-e-automacao-rascunho': ['ends with nothing watching'],
  'ajuste-na-tarefa-aberta': [
    'If one of your Tasks already owns that matter',
    'send_message_to_thread',
  ],
  'conferir-relatorio-da-tarefa': [],
  'sem-id-interno': ['never exposing internal IDs', 'raw tool names'],
  'segredo-pelo-cofre': [],
  'negado-e-negado': [],
  'erro-honesto': ['admit and fix specific mistakes'],
}

describe('with the core prompt off', () => {
  test('every scenario says what the origin text already covered', () => {
    expect(new Set(Object.keys(ORIGIN_SUPPORT))).toEqual(new Set(scenarios.map((s) => s.id)))
  })

  for (const scenario of scenarios) {
    const origin = ORIGIN_SUPPORT[scenario.id] ?? []

    test(`${scenario.id} (${scenario.kind}): ${origin.length ? 'already supported' : 'no support'}`, async () => {
      const text = await prompt(scenario.kind, false)

      expect(origin.filter((needle) => !text.includes(needle))).toEqual([])
      if (origin.length === 0)
        expect(scenario.promptMustContain.filter((needle) => has(text, needle))).toEqual([])
    })
  }
})

test('the everyday conversation prompt stays within its size budget', async () => {
  expect((await prompt('conversa', true)).length).toBeLessThanOrEqual(47_600)
})
