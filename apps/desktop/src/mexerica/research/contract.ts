// What Desktop and the server agree on for web research (MEP-1598): the person's own Exa and
// Firecrawl keys, the one service in use and the Bots let into each.
import { parseSavedKeys } from '../voice/saved-keys.ts'

import type { SavedKey } from '../voice/saved-keys'

export const RESEARCH_SERVICES = ['exa', 'firecrawl'] as const
export type ResearchService = (typeof RESEARCH_SERVICES)[number]

export type ResearchOffer = {
  services: ResearchService[]
  callsPerTurn: number
  callsPerDay: number
  correctionCheck?: true
  managedSources?: true
}

export type ResearchState = {
  /** The one service in use, or none. */
  active: ResearchService | null
  keys: SavedKey<ResearchService>[]
  /** The Bots let into each service, by id. */
  bots: Record<ResearchService, string[]>
}

export const RESEARCH_SERVICE_INFO: Record<ResearchService, { name: string; keysUrl: string }> = {
  exa: { name: 'Exa', keysUrl: 'https://dashboard.exa.ai/api-keys' },
  firecrawl: { name: 'Firecrawl', keysUrl: 'https://www.firecrawl.dev/app/api-keys' },
}

const knownService = (value: unknown): value is ResearchService =>
  RESEARCH_SERVICES.some((service) => service === value)

const positive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0

/** Null on a server without research, or whose offer this app cannot read: nothing is shown. */
export function parseResearchOffer(value: unknown): ResearchOffer | null {
  const offer = (value as { research?: Record<string, unknown> } | null)?.research

  if (!offer || !Array.isArray(offer.services)) return null
  const services = offer.services.filter(knownService)

  if (!services.length || !positive(offer.callsPerTurn) || !positive(offer.callsPerDay)) return null

  return {
    services,
    callsPerTurn: offer.callsPerTurn,
    callsPerDay: offer.callsPerDay,
    ...(offer.correctionCheck === true && { correctionCheck: true as const }),
    ...(offer.managedSources === true ? { managedSources: true as const } : {}),
  }
}

const ids = (value: unknown): string[] => {
  if (!Array.isArray(value) || !value.every((id) => typeof id === 'string'))
    throw new Error('Unexpected research answer')

  return value as string[]
}

/** The state as the server holds it; an answer this app cannot read fails, never reads as "none". */
export function parseResearchState(value: unknown): ResearchState {
  const sent = value as { active?: unknown; bots?: Record<string, unknown> } | null

  if (!sent || (sent.active !== null && !knownService(sent.active)))
    throw new Error('Unexpected research answer')

  return {
    active: sent.active,
    keys: parseSavedKeys(value, RESEARCH_SERVICES),
    bots: { exa: ids(sent.bots?.exa), firecrawl: ids(sent.bots?.firecrawl) },
  }
}

export const hasWorkingKey = (state: ResearchState, service: ResearchService) =>
  state.keys.some((key) => key.provider === service && key.status === 'ok')
