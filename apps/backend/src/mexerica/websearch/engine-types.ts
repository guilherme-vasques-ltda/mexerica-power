import type { WebSearchBudgetLedger } from './budget'
import type { ResolveTargetFn, SafeFetchFn } from './policy'
import type {
  ChainAttempt,
  RecipeCatalog,
  SecretProvider,
  SocialPlatform,
  WebFetchResponse,
  WebSearchResponse,
} from './schema'
import type { MexericaWebsearchSettings } from '@/config/mexerica-websearch'
import type { meterWebSearch } from '@/mexerica/metering/sources'

export type ExecutionScope = {
  userId: string
  actorUserId?: string
  teamId?: string | null
  botId?: string
  sessionId: string
  turnKey?: string
}

export type ResolvedSecret = { apiKey: string; keySource: 'ours' | 'own' }

export type SecretResolver = (
  provider: SecretProvider,
  scope: Pick<ExecutionScope, 'userId' | 'teamId'>,
) => Promise<ResolvedSecret | null>

export type WebSearchMeterFn = typeof meterWebSearch

export type WebSearchEngineDeps = {
  config?: MexericaWebsearchSettings
  catalog?: RecipeCatalog
  budget?: WebSearchBudgetLedger
  secretResolver?: SecretResolver
  fetchFn?: SafeFetchFn
  resolveTarget?: ResolveTargetFn
  meter?: WebSearchMeterFn
  now?: () => number
}

export type WebSearchEngine = {
  search: (
    input: { query: string; count?: number; days?: number },
    scope: ExecutionScope,
  ) => Promise<WebSearchResponse>
  fetchPage: (input: { url: string }, scope: ExecutionScope) => Promise<WebFetchResponse>
  searchSocial: (
    input: { platform: SocialPlatform; query: string; count?: number; days?: number },
    scope: ExecutionScope,
  ) => Promise<WebSearchResponse>
}

export class WebSearchError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly attempts: ChainAttempt[] = [],
  ) {
    super(message)
    this.name = 'WebSearchError'
  }
}
