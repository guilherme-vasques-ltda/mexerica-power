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
