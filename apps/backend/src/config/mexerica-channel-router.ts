import { bool, boundedFloat, optional } from './env'
import { gatewayUrl } from './mexerica-ai-gateway'

/**
 * Who answers in a channel, asked to the Jev classifier through the Cloudflare AI Gateway. Off
 * unless MEXERICA_CHANNEL_ROUTER_JEV is true and the URL is an HTTPS AI Gateway address; it uses
 * the gateway's token. Off, every post the rule leaves open wakes every Bot, as before.
 */
export function mexericaChannelRouterConfig() {
  const url = gatewayUrl(optional('MEXERICA_CHANNEL_ROUTER_JEV_URL'))

  return {
    /** Native agent-to-agent handoffs stop after two since the last person wrote. */
    limitDiscussion: bool('MEXERICA_CHANNEL_HANDOFF_LIMIT', true),
    enabled: bool('MEXERICA_CHANNEL_ROUTER_JEV', false) && Boolean(url),
    url: url ?? '',
    model: optional('MEXERICA_CHANNEL_ROUTER_JEV_MODEL') ?? 'jev-1.14.0',
    /** Below this probability for its best answer, every Bot wakes. */
    minConfidence: boundedFloat('MEXERICA_CHANNEL_ROUTER_MIN_CONFIDENCE', 0.6, {
      min: 0.5,
      max: 0.99,
    }),
    /** Estimated USD the whole server may spend on it per UTC day; past it, every Bot wakes. */
    dailyUsd: boundedFloat('MEXERICA_CHANNEL_ROUTER_DAILY_USD', 1, { min: 0.01, max: 1_000 }),
    /** USD per million input tokens, for the usage record and the daily cap; never zero. */
    usdPerMtok: boundedFloat('MEXERICA_CHANNEL_ROUTER_USD_PER_MTOK', 0.042, {
      min: 0.001,
      max: 100,
    }),
  }
}
