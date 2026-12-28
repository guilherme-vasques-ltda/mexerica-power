import { classifyHttpStatus, emitSearchMeter, failedAttempt } from './engine-fetch'
import { parseDuckDuckGoHtml, parseExaMcpResult, parseJsonRecipeItems } from './parsers'
import { evaluateDomainPolicy } from './policy'
import { sanitizeSearchItems, WEB_OUTSIDE_WARNING, webSignalFields } from './sanitize'

import type { BudgetReservation } from './budget'
import type { ExecutionScope, WebSearchMeterFn } from './engine-types'
import type { ParseResult, RawSearchItem } from './parsers'
import type { DomainPolicy, SafeFetchResult } from './policy'
import type { ChainAttempt, WebSearchRecipe, WebSearchResponse } from './schema'

export type SearchOutcome =
  | { ok: true; response: WebSearchResponse; attempt: ChainAttempt }
  | { ok: false; attempt: ChainAttempt }

function parseSearchBody(recipe: WebSearchRecipe, body: string): ParseResult {
  if (recipe.transport === 'mcp-http') return parseExaMcpResult(body)
  if (recipe.parser === 'duckduckgo-html') return parseDuckDuckGoHtml(body)
  if (recipe.parser === 'json') return parseJsonRecipeItems(body, recipe)

  return { ok: false, reason: 'invalid_payload', items: [] }
}

function filterSearchItems(
  items: readonly RawSearchItem[],
  policy: DomainPolicy,
): (RawSearchItem & { domain: string })[] {
  const out: (RawSearchItem & { domain: string })[] = []

  for (const item of items) {
    const check = evaluateDomainPolicy(item.url, policy, { enforceAllowlist: true })

    if (check.ok) out.push({ ...item, url: check.url.toString(), domain: check.domain })
  }

  return out
}

/** Settles budget, records metering, and builds the sanitized search response or failure attempt. */
export async function settleSearchResponse(opts: {
  recipe: WebSearchRecipe
  res: SafeFetchResult
  reservation: BudgetReservation
  worstCaseUsd: number
  count: number
  query: string
  started: number
  policy: DomainPolicy
  keySource: 'ours' | 'own'
  scope: ExecutionScope
  meter: WebSearchMeterFn
  now: () => number
}): Promise<SearchOutcome> {
  const { recipe, res, reservation, started, now, scope, keySource, meter } = opts

  const fail = async (reason: string, billed: number): Promise<SearchOutcome> => {
    if (billed > 0) reservation.settle(billed)
    else reservation.release()
    if (res.ok || res.sentNetworkRequest) {
      await emitSearchMeter({
        meter,
        recipe,
        scope,
        keySource,
        estimatedCostUsd: billed,
        ok: false,
        nowMs: now(),
      })
    }

    return {
      ok: false,
      attempt: failedAttempt({
        recipe,
        started,
        nowMs: now(),
        reason,
        costUsd: billed,
        status: res.status,
      }),
    }
  }

  if (!res.ok) {
    const billed = res.code === 'websearch_timeout' && res.sentNetworkRequest

    return fail(res.code, billed ? opts.worstCaseUsd : 0)
  }

  if (res.status < 200 || res.status >= 300) {
    const { chargeOnError, perCallUsd } = recipe.pricing

    return fail(classifyHttpStatus(res.status), chargeOnError ? perCallUsd : 0)
  }

  const parsed = parseSearchBody(recipe, res.body)

  if (!parsed.ok) {
    return fail(parsed.reason, recipe.pricing.perCallUsd)
  }

  const sanitized = sanitizeSearchItems(filterSearchItems(parsed.items, opts.policy), opts.count)

  if (sanitized.items.length === 0) {
    return fail('empty_results', recipe.pricing.perCallUsd)
  }

  const actualUsd = recipe.pricing.perCallUsd + recipe.pricing.perItemUsd * sanitized.items.length

  reservation.settle(actualUsd)
  await emitSearchMeter({
    meter,
    recipe,
    scope,
    keySource,
    estimatedCostUsd: actualUsd,
    ok: true,
    nowMs: now(),
  })

  return {
    ok: true,
    attempt: {
      recipe: recipe.name,
      tier: recipe.tier,
      ok: true,
      status: res.status,
      durationMs: Math.max(0, now() - started),
      costUsd: actualUsd,
    },
    response: {
      query: opts.query,
      provider: recipe.name,
      tier: recipe.tier,
      items: sanitized.items,
      attempts: [],
      costUsd: actualUsd,
      ...webSignalFields(sanitized),
      note: WEB_OUTSIDE_WARNING,
    },
  }
}
