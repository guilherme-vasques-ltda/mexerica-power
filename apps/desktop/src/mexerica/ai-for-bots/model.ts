// What the AI for Bots screen says, worked out from the app's state so it can be tested apart.

import { LOCAL_AGENT_PROVIDERS, PROGRAM_NAMES } from '../../api/local-agent-providers.ts'

import type { LocalAgentProvider } from '../../api/local-agent-providers.ts'
import type { ConnectAiLink } from '../connect-ai/links.ts'
import type { LocalEngine } from '../engine/contract.ts'

export type NowStatus =
  | { kind: 'checking' }
  /** Mexerica AI, in the engine that comes with the app, answers for the Bots here. */
  | { kind: 'mexerica' }
  /** It comes with the app but is not turned on for this account yet. */
  | { kind: 'included' }
  | { kind: 'unavailable' }
  /** An AI account of the person's own, by its name. */
  | { kind: 'own'; name: string }
  /** No AI chosen here yet, and the engine is not offered: the choice is below. */
  | { kind: 'choose' }

type NowInput = {
  engineEnabled: boolean
  offer: { data: LocalEngine | null | undefined; isLoading: boolean; isError: boolean }
  links: ConnectAiLink[]
  cardName: (card: ConnectAiLink['card']) => string
  /** Set while the engine is being retired: this computer's own agent, which takes its place. */
  pi?: { runtimeId: string | null; connections: { name: string; ready: boolean }[]; ai: boolean }
}

export function nowStatus({ engineEnabled, offer, links, cardName, pi }: NowInput): NowStatus {
  if (engineEnabled) {
    if (offer.isError) return { kind: 'unavailable' }
    if (!offer.data) return offer.isLoading ? { kind: 'checking' } : { kind: 'unavailable' }
    const ready = offer.data.profiles.filter((profile) => profile.primary && profile.ready)

    if (ready.some((profile) => profile.card === 'mexerica')) return { kind: 'mexerica' }
    const own = ready.at(0) ?? offer.data.profiles.find((profile) => profile.primary)

    if (own) return { kind: 'own', name: own.label }

    return pi ? onPi(pi) : { kind: 'included' }
  }
  const link = links.at(0)

  return link ? { kind: 'own', name: cardName(link.card) } : { kind: 'choose' }
}

function onPi({ runtimeId, connections, ai }: NonNullable<NowInput['pi']>): NowStatus {
  const own = connections.find((connection) => connection.ready)

  if (own) return { kind: 'own', name: own.name }

  return runtimeId && ai ? { kind: 'mexerica' } : { kind: 'choose' }
}

/** The Bots' own engine and the custom ACP program are not programs a person installed. */
export const PROGRAM_PROVIDERS = LOCAL_AGENT_PROVIDERS.filter(
  (provider): provider is Exclude<LocalAgentProvider, 'custom'> => provider !== 'custom',
)

export const programName = (provider: LocalAgentProvider) =>
  provider === 'custom' ? provider : PROGRAM_NAMES[provider]
