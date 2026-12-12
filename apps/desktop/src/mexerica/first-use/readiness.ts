// Where a new account stands on the way to its first Bot's first answer: an AI to think with,
// this computer connected to run it, then the Bot. One rule here, so the guide, the connect step
// and the new-Bot form never disagree about what is missing.

import { readyLocalAgents } from '../../views/onboarding/setup/agentSetup.ts'

import type { LocalRuntimeState } from '../../api/device-types.ts'
import type { RuntimeInstance } from '../../types/runtime.ts'

export type ComputerLink = 'ready' | 'connecting' | 'down'

export type FirstUseStep = 'ai' | 'computer' | 'bot'

/** This computer's own connection, as the desktop reports it: nothing to do, wait, or reconnect. */
export function computerLink(state: LocalRuntimeState | null | undefined): ComputerLink {
  if (!state?.userId) return 'connecting'
  if (state.connection === 'online') return 'ready'
  if (state.connection === 'reconnecting') return 'connecting'

  return 'down'
}

type AiSources = {
  /** This computer's own CLI sign-ins and the OpenCode cards, as the desktop reports them. */
  state: LocalRuntimeState | null | undefined
  /** The team's agents, so a teammate's signed-in agent counts too. */
  instances: readonly RuntimeInstance[]
  /** The runtimes that are Connect your AI cards: OpenCode with a key of the person's own. */
  cardRuntimeIds: ReadonlySet<string>
  /** Whether the server offers IA do Mexerica to this account. */
  mexericaAi: boolean
}

/**
 * Whether a Bot has an AI to think with that somebody chose. OpenCode is always signed in, to the
 * free third-party models it ships with, so on its own it never counts: it needs a card's key or
 * IA do Mexerica behind it. Whether the computer is online is a separate question (computerLink).
 */
export function hasAi({ state, instances, cardRuntimeIds, mexericaAi }: AiSources): boolean {
  if (readyLocalAgents(state ?? null).length > 0) return true

  return instances.some((instance) => {
    if (instance.status !== 'active' || instance.notReady || instance.deletion) return false
    if (instance.local?.signedIn === false) return false
    if (instance.provider !== 'opencode') return true

    return cardRuntimeIds.has(instance.id) || mexericaAi
  })
}

/** What the person does next: connect an AI, then this computer, then make the Bot. */
export function nextStep(ai: boolean, computer: ComputerLink): FirstUseStep {
  if (!ai) return 'ai'
  if (computer !== 'ready') return 'computer'

  return 'bot'
}
