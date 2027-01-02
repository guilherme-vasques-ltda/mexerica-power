// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { t } from '../i18n/index.ts'
import { shownLocalAgentLabel } from '../mexerica/chat/localAgentLabel.ts'
import { freeModelsOnly } from '../mexerica/cloud-customer/connected-ai.ts'
import { shownEngineName } from '../mexerica/engine/builtInName.ts'

import type { LocalRuntimeSummary } from '../types/runtime.ts'

export type ThisComputer = { userId: string; deviceId: string } | null

/** Local: this computer. Remote: the owner's other computers. Cloud: the team's agents. */
export type AgentTier = 'local' | 'remote' | 'cloud'

type NamedAgent = { id?: string; label: string; local?: LocalRuntimeSummary }

const LOCAL_ID =
  /^local_([A-Za-z0-9-]+)_([A-Za-z0-9-]+)(?:_(?:codex|grok|antigravity|opencode|dsh|hermes|pi|cursor|codebuddy|minimax))?$/u

function localRef(agent: NamedAgent): { userId: string; deviceId: string } | null {
  if (agent.local) return { userId: agent.local.ownerUserId, deviceId: agent.local.deviceId }
  const match = agent.id ? LOCAL_ID.exec(agent.id) : null

  return match?.[1] && match[2] ? { userId: match[1], deviceId: match[2] } : null
}

/**
 * Whether a computer is this one. A device id names the machine, not the account: one machine
 * signed in with two accounts is two computers, and only the one signed in here is this one.
 */
export function isThisComputer(
  here: ThisComputer,
  computer: { userId?: string; deviceId?: string } | null | undefined,
): boolean {
  return Boolean(here && computer?.userId === here.userId && computer.deviceId === here.deviceId)
}

export function agentTier(agent: NamedAgent, owner: ThisComputer): AgentTier {
  const ref = localRef(agent)

  if (!ref) return 'cloud'

  return isThisComputer(owner, ref) ? 'local' : 'remote'
}

/**
 * The one name for an agent everywhere it is shown. A local agent is named for
 * its computer — "Local" on this one — and its provider is the subtitle.
 */
export function agentName(agent: NamedAgent, owner: ThisComputer): string {
  const tier = agentTier(agent, owner)

  if (tier === 'cloud') return shownEngineName(agent.label)

  return shownEngineName(shownLocalAgentLabel(agent.label, agent.local?.deviceLabel))
}

type SelectableAgent = NamedAgent & {
  status: 'active' | 'disabled'
  notReady?: boolean
  provider?: string
}

/** What an agent out of reach is called: one with a reason is on a connected computer. */
export const awayWord = (local: { agentUnavailable?: boolean } | undefined) =>
  local?.agentUnavailable ? t('Unavailable') : t('Offline')

/** Why an agent cannot take a turn now: listed greyed out with this, never chosen. */
export function unavailable(agent: NamedAgent): string | null {
  if (agent.local?.online === false) return awayWord(agent.local)
  if (agent.local?.signedIn === false) return t('Signed out')

  return null
}

function listable(agent: SelectableAgent): boolean {
  return agent.status === 'active' && !agent.notReady && !agent.local?.modelOff
}

/** The one rule for an agent a conversation can run on: listed, and not unavailable. */
export function usable(agent: SelectableAgent): boolean {
  return listable(agent) && !unavailable(agent)
}

/**
 * On an instabox Box that is not connected: a message wakes it, so it can start a conversation.
 * One with a reason is connected, so there is nothing to wake.
 */
export const pausedOnBox = (local: LocalRuntimeSummary | undefined): boolean =>
  local?.online === false && !local.agentUnavailable && local.box?.provider === 'instabox'

/** Whether a new conversation's first message can go to this agent, waking its Box if needed. */
export const startable = (agent: SelectableAgent): boolean =>
  usable(agent) || (listable(agent) && pausedOnBox(agent.local) && agent.local?.signedIn !== false)

/** The picker lists these; the unavailable ones it shows but does not offer. */
export function listedAgents<T extends SelectableAgent>(agents: readonly T[]): T[] {
  return agents.filter(listable)
}

// This computer's Claude Code, then its other agents, then any other: the one
// the person most likely just set up comes first.
function nearness(agent: SelectableAgent, owner: ThisComputer): number {
  if (agentTier(agent, owner) !== 'local') return 2

  return agent.provider === 'claude-code' ? 0 : 1
}

/**
 * A new conversation starts on the nearest usable agent; among equally near
 * ones, an AI someone connected before OpenCode on its free models, then the
 * one with the most quota left, unknown counting as full.
 */
export function defaultAgent<T extends SelectableAgent & { id: string }>(
  agents: readonly T[],
  owner: ThisComputer,
  usedPercent: (agent: T) => number | undefined = () => {},
): T | undefined {
  let best: T | undefined
  let bestRank = [Infinity]

  for (const agent of agents) {
    if (!usable(agent)) continue
    const rank = [nearness(agent, owner), Number(freeModelsOnly(agent)), usedPercent(agent) ?? 0]
    const differs = rank.findIndex((value, index) => value !== bestRank[index])

    if (differs >= 0 && rank[differs]! < (bestRank[differs] ?? Infinity)) {
      best = agent
      bestRank = rank
    }
  }

  return best
}

/**
 * The agent on a paused Box a new chat starts on: the last one picked, or any when nothing is on.
 * Someone's other computer that is on never stands in silently for the Box they picked.
 */
export function pausedBoxAgent<T extends SelectableAgent & { id: string; deletion?: unknown }>(
  agents: readonly T[],
  lastPickedId: string | undefined,
): T | undefined {
  const paused = agents.filter(
    (agent) => !agent.deletion && startable(agent) && pausedOnBox(agent.local),
  )
  const last = paused.find((agent) => agent.id === lastPickedId)

  return last ?? (agents.some(usable) ? undefined : paused[0])
}

/** The agent a new chat starts on: the last one picked while it can still run, else the default. */
export function newChatAgent<T extends SelectableAgent & { id: string }>(
  agents: readonly T[],
  lastPickedId: string | undefined,
  owner: ThisComputer,
  usedPercent?: (agent: T) => number | undefined,
): T | undefined {
  const last = agents.find((agent) => agent.id === lastPickedId)

  return last && usable(last) ? last : defaultAgent(agents, owner, usedPercent)
}
