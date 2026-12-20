import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { meterWebSearch } from '@/mexerica/metering/sources'

import { sharedWebSearchBudget } from './budget'
import { loadRecipeCatalog, selectRecipes } from './catalog'
import { failedAttempt, runFetchChain } from './engine-fetch'
import { settleSearchResponse } from './engine-search'
import { WebSearchError } from './engine-types'
import { executeRecipeTransport } from './transport'

import type { SearchOutcome } from './engine-search'
import type {
  ExecutionScope,
  SecretResolver,
  WebSearchEngine,
  WebSearchEngineDeps,
} from './engine-types'
import type { DomainPolicy } from './policy'
import type {
  ChainAttempt,
  RecipeCatalog,
  RecipeKind,
  SocialPlatform,
  WebSearchRecipe,
  WebSearchResponse,
} from './schema'
import type { MexericaWebsearchSettings } from '@/config/mexerica-websearch'

export { WebSearchError } from './engine-types'
export type {
  ExecutionScope,
  ResolvedSecret,
  SecretResolver,
  WebSearchEngine,
  WebSearchEngineDeps,
  WebSearchMeterFn,
} from './engine-types'

let cachedDefaultCatalog: RecipeCatalog | null = null

function getDefaultCatalog(): RecipeCatalog {
  cachedDefaultCatalog ??= loadRecipeCatalog()

  return cachedDefaultCatalog
}

function defaultSecretResolver(settings: MexericaWebsearchSettings): SecretResolver {
  return (provider) => {
    const apiKey = settings.keys[provider]

    return Promise.resolve(apiKey ? { apiKey, keySource: 'ours' } : null)
  }
}

/** Creates the free-first web/social search and SSRF-guarded fetch orchestrator. */
export function createWebSearchEngine(deps: WebSearchEngineDeps = {}): WebSearchEngine {
  const settings = deps.config ?? config.mexericaWebsearch
  const catalog = deps.catalog ?? getDefaultCatalog()
  const budget = deps.budget ?? sharedWebSearchBudget
  const secretResolver = deps.secretResolver ?? defaultSecretResolver(settings)
  const meter = deps.meter ?? meterWebSearch
  const now = deps.now ?? (() => Date.now())
  const fetchDeps = { fetchFn: deps.fetchFn, resolveTarget: deps.resolveTarget }
  const policy: DomainPolicy = {
    blockedDomains: settings.blockedDomains,
    allowedDomains: settings.allowedDomains,
  }

  async function trySearchRecipe(
    recipe: WebSearchRecipe,
    input: { query: string; count: number; days?: number; platform?: SocialPlatform },
    scope: ExecutionScope,
  ): Promise<SearchOutcome> {
    const started = now()
    const resolvedKey = recipe.secretRef
      ? await secretResolver(recipe.secretRef.provider, {
          userId: scope.userId,
          teamId: scope.teamId,
        })
      : null

    if (recipe.secretRef?.required && !resolvedKey) {
      return {
        ok: false,
        attempt: failedAttempt({ recipe, started, nowMs: now(), reason: 'missing_api_key' }),
      }
    }

    const keySource = resolvedKey?.keySource ?? 'ours'
    const worstCaseUsd = recipe.pricing.perCallUsd + recipe.pricing.perItemUsd * input.count
    const reserve = budget.reserve(
      { sessionId: scope.sessionId, turnKey: scope.turnKey },
      {
        worstCaseUsd,
        maxCallsPerTurn: settings.maxCallsPerTurn,
        turnCapUsd: settings.turnCapUsd,
        taskCapUsd: settings.taskCapUsd,
      },
    )

    if (!reserve.ok) {
      return {
        ok: false,
        attempt: failedAttempt({ recipe, started, nowMs: now(), reason: reserve.reason }),
      }
    }

    const res = await executeRecipeTransport({
      recipe,
      varsInput: {
        query: input.query,
        count: input.count,
        days: input.days,
        apiKey: resolvedKey?.apiKey,
        platform: input.platform,
        nowMs: now(),
      },
      settings,
      policy,
      enforceAllowlist: false,
      deps: fetchDeps,
    })

    return settleSearchResponse({
      recipe,
      res,
      reservation: reserve.reservation,
      worstCaseUsd,
      count: input.count,
      query: input.query,
      started,
      policy,
      keySource,
      scope,
      meter,
      now,
    })
  }

  async function runSearchChain(
    kind: Extract<RecipeKind, 'search' | 'social'>,
    input: { query: string; count?: number; days?: number; platform?: SocialPlatform },
    scope: ExecutionScope,
  ): Promise<WebSearchResponse> {
    const count = Math.max(1, Math.min(input.count ?? 5, 10))
    const recipes = selectRecipes(catalog, {
      kind,
      platform: input.platform,
      enabledRecipes: settings.enabledRecipes,
      paidFallback: settings.paidFallback,
      freeFirst: true,
    })
    const attempts: ChainAttempt[] = []
    const scoped: ExecutionScope = scope.turnKey?.trim()
      ? scope
      : { ...scope, turnKey: randomUUID() }

    for (const recipe of recipes) {
      const outcome = await trySearchRecipe(recipe, { ...input, count }, scoped)

      attempts.push(outcome.attempt)
      if (outcome.ok) return { ...outcome.response, attempts }
    }

    throw new WebSearchError(
      'websearch_all_providers_failed',
      'All eligible search recipes failed or were skipped.',
      attempts,
    )
  }

  return {
    search: (input, scope) => runSearchChain('search', input, scope),
    searchSocial: (input, scope) => runSearchChain('social', input, scope),
    fetchPage: (input, scope) =>
      runFetchChain({ settings, catalog, budget, policy, fetchDeps, meter, now }, input.url, scope),
  }
}
