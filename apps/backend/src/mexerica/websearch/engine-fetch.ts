import { randomUUID } from 'node:crypto'

import { redactSecretsSync } from '@/lib/secrets/scan'

import { selectRecipes } from './catalog'
import { WebSearchError } from './engine-types'
import { parseDirectHtml } from './parsers'
import { evaluateDomainPolicy } from './policy'
import { sanitizeFetchedPage, WEB_OUTSIDE_WARNING } from './sanitize'
import { executeRecipeTransport } from './transport'

import type { WebSearchBudgetLedger } from './budget'
import type { ExecutionScope, WebSearchMeterFn } from './engine-types'
import type { DomainPolicy, ResolveTargetFn, SafeFetchFn } from './policy'
import type { ChainAttempt, RecipeCatalog, WebFetchResponse, WebSearchRecipe } from './schema'
import type { MexericaWebsearchSettings } from '@/config/mexerica-websearch'

export type FetchRunnerCtx = {
  settings: MexericaWebsearchSettings
  catalog: RecipeCatalog
  budget: WebSearchBudgetLedger
  policy: DomainPolicy
  fetchDeps: { fetchFn?: SafeFetchFn; resolveTarget?: ResolveTargetFn }
  meter: WebSearchMeterFn
  now: () => number
}

export function classifyHttpStatus(status: number): string {
  if (status === 429) return 'rate_limited'

  return status >= 500 ? `upstream_${String(status)}` : `http_${String(status)}`
}

export function failedAttempt(opts: {
  recipe: WebSearchRecipe
  started: number
  nowMs: number
  reason: string
  costUsd?: number
  status?: number
}): ChainAttempt {
  return {
    recipe: opts.recipe.name,
    tier: opts.recipe.tier,
    ok: false,
    ...(opts.status !== undefined ? { status: opts.status } : {}),
    reason: redactSecretsSync(opts.reason).slice(0, 200),
    durationMs: Math.max(0, opts.nowMs - opts.started),
    costUsd: opts.costUsd ?? 0,
  }
}

export async function emitSearchMeter(opts: {
  meter: WebSearchMeterFn
  recipe: WebSearchRecipe
  scope: ExecutionScope
  keySource: 'ours' | 'own'
  estimatedCostUsd: number
  ok: boolean
  nowMs: number
}) {
  if (!opts.scope.userId) return
  await Promise.resolve(
    opts.meter({
      requestId: randomUUID(),
      provider: opts.recipe.name,
      payerUserId: opts.scope.userId,
      actorUserId: opts.scope.actorUserId,
      teamId: opts.scope.teamId,
      botId: opts.scope.botId,
      keySource: opts.keySource,
      estimatedCostUsd: opts.recipe.tier === 'free' ? 0 : opts.estimatedCostUsd,
      ok: opts.ok,
      at: new Date(opts.nowMs),
    }),
  ).catch(() => {
    /* Metering failures must never fail websearch execution. */
  })
}

export async function runFetchChain(
  ctx: FetchRunnerCtx,
  url: string,
  scope: ExecutionScope,
): Promise<WebFetchResponse> {
  const preCheck = evaluateDomainPolicy(url, ctx.policy, { enforceAllowlist: true })

  if (!preCheck.ok) throw new WebSearchError(preCheck.code, preCheck.reason)
  const recipes = selectRecipes(ctx.catalog, {
    kind: 'fetch',
    enabledRecipes: ctx.settings.enabledRecipes,
    paidFallback: ctx.settings.paidFallback,
    freeFirst: true,
  })
  const attempts: ChainAttempt[] = []
  const trimmedTurn = scope.turnKey?.trim()
  const effectiveTurnKey = trimmedTurn && trimmedTurn.length > 0 ? trimmedTurn : randomUUID()

  for (const recipe of recipes) {
    const started = ctx.now()
    const reserve = ctx.budget.reserve(
      { sessionId: scope.sessionId, turnKey: effectiveTurnKey },
      {
        worstCaseUsd: recipe.pricing.perCallUsd,
        maxCallsPerTurn: ctx.settings.maxCallsPerTurn,
        turnCapUsd: ctx.settings.turnCapUsd,
        taskCapUsd: ctx.settings.taskCapUsd,
      },
    )

    if (!reserve.ok) {
      attempts.push(failedAttempt({ recipe, started, nowMs: ctx.now(), reason: reserve.reason }))
      continue
    }

    const res = await executeRecipeTransport({
      recipe,
      varsInput: { url: preCheck.url.toString(), nowMs: ctx.now() },
      settings: ctx.settings,
      policy: ctx.policy,
      enforceAllowlist: true,
      deps: ctx.fetchDeps,
    })

    if (!res.ok) {
      reserve.reservation.release()
      if (res.sentNetworkRequest) {
        await emitSearchMeter({
          meter: ctx.meter,
          recipe,
          scope,
          keySource: 'ours',
          estimatedCostUsd: 0,
          ok: false,
          nowMs: ctx.now(),
        })
      }
      attempts.push(
        failedAttempt({ recipe, started, nowMs: ctx.now(), reason: res.code, status: res.status }),
      )
      continue
    }
    if (res.status < 200 || res.status >= 300) {
      reserve.reservation.release()
      await emitSearchMeter({
        meter: ctx.meter,
        recipe,
        scope,
        keySource: 'ours',
        estimatedCostUsd: 0,
        ok: false,
        nowMs: ctx.now(),
      })
      attempts.push(
        failedAttempt({
          recipe,
          started,
          nowMs: ctx.now(),
          reason: classifyHttpStatus(res.status),
          status: res.status,
        }),
      )
      continue
    }

    const extracted = parseDirectHtml(res.body, res.contentType)
    const sanitized = sanitizeFetchedPage({
      url: preCheck.url.toString(),
      finalUrl: res.finalUrl,
      title: extracted.title,
      text: extracted.text,
      contentType: res.contentType,
      streamTruncated: res.truncated,
    })

    reserve.reservation.settle(recipe.pricing.perCallUsd)
    await emitSearchMeter({
      meter: ctx.meter,
      recipe,
      scope,
      keySource: 'ours',
      estimatedCostUsd: recipe.pricing.perCallUsd,
      ok: true,
      nowMs: ctx.now(),
    })
    attempts.push({
      recipe: recipe.name,
      tier: recipe.tier,
      ok: true,
      status: res.status,
      durationMs: Math.max(0, ctx.now() - started),
      costUsd: recipe.pricing.perCallUsd,
    })

    return {
      page: sanitized.page,
      provider: recipe.name,
      tier: recipe.tier,
      attempts,
      costUsd: recipe.pricing.perCallUsd,
      injectionSignalsDetected: sanitized.injectionSignalsDetected,
      note: WEB_OUTSIDE_WARNING,
    }
  }

  throw new WebSearchError(
    'websearch_fetch_failed',
    'Failed to fetch page with eligible recipes.',
    attempts,
  )
}
