import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { systemSender } from '@/lib/agent/message-system-sender'
import { TRIGGER_SENDER_PREFIX } from '@/lib/agent/trigger-missed-runs'
import { brandForModel, brandSystemPrompt } from '@/mexerica/model-brand'

import { withUnattendedRun } from './unattended'

import type { ScenarioKind } from './scenarios'

// The real base prompt of each kind of conversation a scenario runs in. The caller puts
// scenarioRows() in an in-memory database that stands in for @/lib/db before the first call.
export const SCENARIO_TEAM = new ObjectId().toHexString()
export const SCENARIO_SESSION: Record<ScenarioKind, string> = {
  conversa: 'chat',
  bot: 'bot',
  tarefa: 'task',
  canal: 'channel-bot',
  automacao: 'bot',
  'automacao-novidade': 'bot',
}

export function scenarioRows() {
  return [
    { sessionId: 'chat', userId: 'owner', teamId: SCENARIO_TEAM, title: 'Conversa' },
    { sessionId: 'bot', userId: 'owner', teamId: SCENARIO_TEAM, title: 'Lia', avatar: 'a' },
    {
      sessionId: 'task',
      userId: 'owner',
      teamId: SCENARIO_TEAM,
      title: 'Relatório',
      parentSessionId: 'bot',
      metadata: { source: 'agent.thread' },
    },
    { sessionId: 'channel-bot', userId: 'owner', teamId: SCENARIO_TEAM, title: 'Ana', avatar: 'b' },
    {
      sessionId: 'room',
      userId: 'owner',
      teamId: SCENARIO_TEAM,
      title: 'Sala',
      kind: 'channel',
      agentSessionIds: ['channel-bot'],
    },
  ]
}

const FIRE = {
  metadata: systemSender(`${TRIGGER_SENDER_PREFIX}${new ObjectId().toHexString()}`, 'Resumo'),
}

/**
 * The system prompt a scenario's kind of conversation reads, with MEXERICA_AGENT_CORE_PROMPT on or
 * off. It sets that switch on the shared config; the caller restores it when done.
 */
export async function scenarioPrompt(
  kind: ScenarioKind,
  corePrompt: boolean,
  provider: 'claude-code' | 'mexerica-engine' = 'claude-code',
) {
  const { buildPreviewSystemPrompt } = await import('@/lib/claude-code-preview/preview-prompt')

  config.mexericaAgentCorePrompt = corePrompt
  const text = await buildPreviewSystemPrompt({
    userId: 'owner',
    teamId: SCENARIO_TEAM,
    sessionId: SCENARIO_SESSION[kind],
    locale: 'pt-BR',
    provider,
  })

  if (provider !== 'claude-code') return brandSystemPrompt(text)
  const newsOnly = kind === 'automacao-novidade'
  const lead =
    kind === 'automacao' || newsOnly
      ? withUnattendedRun(undefined, 'trigger', [FIRE], newsOnly)
      : undefined

  return [brandSystemPrompt(text), lead && brandForModel(lead)].filter(Boolean).join('\n\n')
}
