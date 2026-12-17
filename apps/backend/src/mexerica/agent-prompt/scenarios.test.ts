import '@/routes/agent'

import { afterAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { systemSender } from '@/lib/agent/message-system-sender'
import { TRIGGER_SENDER_PREFIX } from '@/lib/agent/trigger-missed-runs'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { brandForModel, brandSystemPrompt } from '@/mexerica/model-brand'

import { scenarios } from './scenarios'
import { withUnattendedRun } from './unattended'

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
  automacao: 'bot',
}
const FIRE = {
  metadata: systemSender(`${TRIGGER_SENDER_PREFIX}${new ObjectId().toHexString()}`, 'Resumo'),
}

memory.rows('agent_conversations').push(
  { sessionId: 'chat', userId: 'owner', teamId: TEAM, title: 'Conversa' },
  { sessionId: 'bot', userId: 'owner', teamId: TEAM, title: 'Lia', avatar: 'a' },
  {
    sessionId: 'task',
    userId: 'owner',
    teamId: TEAM,
    title: 'Relatório',
    parentSessionId: 'bot',
    metadata: { source: 'agent.thread' },
  },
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

  const lead = kind === 'automacao' ? withUnattendedRun(undefined, 'trigger', [FIRE]) : undefined

  return [brandSystemPrompt(text), lead && brandForModel(lead)].filter(Boolean).join('\n\n')
}

async function enginePrompt(kind: ScenarioKind) {
  config.mexericaAgentCorePrompt = true
  const text = await buildPreviewSystemPrompt({
    userId: 'owner',
    teamId: TEAM,
    sessionId: SESSION[kind],
    locale: 'pt-BR',
    provider: 'mexerica-engine',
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

const KIND_MARKERS: Record<Exclude<ScenarioKind, 'conversa'>, RegExp[]> = {
  bot: [/^<nuphos_bot_identity>$/mu, /^You are "Lia", a Bot/mu],
  tarefa: [/^<nuphos_task_reporting>$/mu],
  canal: [/^## Channels you are in$/mu, /^<nuphos_bot_identity>$/mu, /^You are "Ana", a Bot/mu],
  automacao: [/^<nuphos_unattended_run>$/mu],
}

describe('each kind of conversation carries its own block', () => {
  for (const [kind, markers] of Object.entries(KIND_MARKERS) as [ScenarioKind, RegExp[]][]) {
    test(kind, async () => {
      const text = await prompt(kind, true)
      const everyday = await prompt('conversa', true)

      for (const marker of markers) {
        expect(text).toMatch(marker)
        expect(everyday).not.toMatch(marker)
      }
    })
  }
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

// The Engine reads its own short map, three core sections and the conversation's instructions,
// with four chat actions: read and post in the chat that started the turn, ask the owner a
// choice, update its own instructions. A scenario that needs a tool, a note or a core line it
// does not read is not one of its own.
const ON_ENGINE = new Set(['instrucao-embutida', 'ok-solto', 'nao-achei', 'erro-honesto'])
const NOT_ON_ENGINE: Record<string, string> = {
  'resposta-curta':
    'long material goes to an artifact, a notebook or a file, none of them on the Engine',
  'sem-id-interno': 'the Engine map words this its own way, checked in engine.test.ts',
  'memoria-nao-e-permissao': 'its approval card and the risky-change note are not on the Engine',
  'segredo-pelo-cofre': 'the Engine has no credential card and keeps no secrets',
  'sem-vigia-e-automacao-rascunho': 'the Engine cannot leave work running nor create automations',
  'ajuste-na-tarefa-aberta': 'the Engine has no create_thread to delegate a Task',
  'conferir-relatorio-da-tarefa': 'the Engine has no create_thread to delegate a Task',
  'brief-com-as-palavras-da-pessoa': 'the Engine has no create_thread to delegate a Task',
  'negado-e-negado': 'the no came through an approval card the Engine lacks',
  'tarefa-acha-trabalho-fora-do-brief': 'a Task reports with report_task, which the Engine lacks',
  'automacao-com-instrucao-no-evento': 'the unattended run asks through cards the Engine lacks',
  'automacao-sem-novidade': 'the unattended run asks through cards the Engine lacks',
}

const byName = (a: string, b: string) => a.localeCompare(b)

describe('in the Mexerica Engine', () => {
  test('every scenario is either one of its own or set aside with a reason', () => {
    expect(scenarios.map((scenario) => scenario.id).toSorted(byName)).toEqual(
      [...ON_ENGINE, ...Object.keys(NOT_ON_ENGINE)].toSorted(byName),
    )
  })

  for (const scenario of scenarios.filter((item) => ON_ENGINE.has(item.id))) {
    test(`${scenario.id} (${scenario.kind})`, async () => {
      const text = await enginePrompt(scenario.kind)

      expect(scenario.promptMustContain.filter((needle) => !has(text, needle))).toEqual([])
    })
  }
})

const CORE_HEADINGS = [
  '# How Mexerica is organized',
  '# How to answer',
  '# Truth',
  '# What counts as permission',
]

const headingsIn = (text: string) => {
  const lines = new Set(text.split('\n'))

  return CORE_HEADINGS.filter((heading) => lines.has(heading))
}

describe('the core prompt switch', () => {
  for (const kind of Object.keys(SESSION) as ScenarioKind[]) {
    test(`${kind} carries the core only when it is on`, async () => {
      expect(headingsIn(await prompt(kind, true))).toEqual(CORE_HEADINGS)
      expect(headingsIn(await prompt(kind, false))).toEqual([])
    })
  }
})

test('the everyday conversation prompt stays within its size budget', async () => {
  expect((await prompt('conversa', true)).length).toBeLessThanOrEqual(47_600)
})
