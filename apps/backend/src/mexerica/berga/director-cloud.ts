// The official service owns these routes. No public model alias or user's saved choice selects them.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { isOfficialServer } from '@/config/mexerica-support-tickets'

import { decisionScore } from '../../../../../packages/skyberga/src/director-decision.ts'
import { mexericaAiAllowed } from '../ai-gateway-account'
import { overDailySpend, reservationFor, utcDay } from '../ai-gateway-budget'
import { gatewayRequest } from '../ai-gateway-request'
import { chatSettlement } from '../ai-gateway-settlement'
import { mongoAiGatewayStore } from '../ai-gateway-store'
import { meterAiUsage } from '../metering/sources'

import type { DecisionState } from '../../../../../packages/skyberga/src/director-decision.ts'
import type { AiGatewaySettings } from '../ai-gateway'
import type { GatewayClassifyDeps } from './autopilot-gateway'
import type { Scope } from './proposal-store'

export const managedDirector = () => isOfficialServer(config.agent.publicBackendUrl)
const alias = 'mexerica-ai'

export function directorGateway(settings: AiGatewaySettings): AiGatewaySettings {
  // Use the provider-native path for both chat and decisions on the shared Cloudflare gateway.
  const url = settings.url.replace(
    /^(https:\/\/gateway\.ai\.cloudflare\.com\/v1\/[^/]+\/[^/]+)(?:\/compat)?$/u,
    '$1/openrouter',
  )

  return { ...settings, url, routes: [{ id: alias, route: 'deepseek/deepseek-v4.1-flash-1214' }] }
}

/** Keep the same access check, budget reservation and usage accounting as the main call. */
export async function managedDecision(
  { userId, teamId }: Scope,
  state: DecisionState,
  signal: AbortSignal,
  plan: GatewayClassifyDeps['plan'],
  overrides: Partial<GatewayClassifyDeps> = {},
) {
  const settings = directorGateway(overrides.settings ?? config.mexericaAiGateway)
  const allowed = overrides.allowed ?? mexericaAiAllowed(settings.allowedUsers)

  if (!settings.enabled || signal.aborted || !(await allowed(userId))) return null
  const caller = { userId, teamId, actorUserId: userId, plan: await plan(teamId) }
  const store = overrides.store ?? mongoAiGatewayStore()

  return decisionScore('openrouter-gemini', state, settings.token, signal, async (_, init) => {
    const body = init.body

    if (typeof body !== 'string') throw new Error('Expected a decision payload')
    const started = new Date()
    const day = utcDay(started)
    const reservation = reservationFor(settings, userId, day, body, { max_tokens: 0 })
    const limits = {
      requests: settings.dailyRequestsPerPerson,
      tokens: settings.dailyTokensPerPerson,
      usd: settings.dailyUsd,
    }

    if (
      signal.aborted ||
      (await overDailySpend(settings, store, day)) ||
      (await store.reserve(reservation, limits)) !== 'held'
    )
      return new Response(null, { status: 429 })
    const settle = chatSettlement({
      input: { settings, caller, store, body, signal, meter: overrides.meter ?? meterAiUsage },
      reservation,
      route: alias,
      started,
      id: randomUUID(),
      hosted: false,
    })
    let response: Response | undefined
    let usage: Record<string, unknown> | undefined

    try {
      response = await gatewayRequest(settings.url + '/decisions', settings.token, body, {
        signal,
        fetch: overrides.fetch,
      })
      const payload = (await response.clone().json()) as { usage?: Record<string, unknown> }

      if (payload.usage) {
        const u = payload.usage

        usage = {
          ...u,
          prompt_tokens: u.prompt_tokens ?? u.input_tokens,
          completion_tokens: u.completion_tokens ?? u.output_tokens,
        }
      }

      return response
    } finally {
      await settle(response?.status ?? 502, usage, !!response)
    }
  })
}
