// Whose published price a runtime pays. A connection this app cannot name pays none that it can show:
// the same model costs something else at each seller.
import type { CatalogModel, ModelPrice } from '../../../shared/mexerica/model-catalog.ts'
import type { LocalRuntimeState } from '../../api'
import type { CardId } from '../connect-ai/connectAiDraft'
import type { ModelChoice } from './match.ts'

/** `maker`: that maker itself. `prefixed`: the model's own prefix names the seller, as OpenCode writes it. */
export type PriceRoute = { seller: 'openrouter' | 'prefixed' } | { seller: 'maker'; maker: string }

/** Programs that run on their maker's account, unless given a provider of their own. */
const ACCOUNT_MAKERS = new Map([
  ['claude-code', 'anthropic'],
  ['codex', 'openai'],
  ['grok', 'x-ai'],
  ['antigravity', 'google'],
])
/** Connect your AI cards that call the maker itself, at its pay-as-you-go address. */
const CARD_MAKERS = new Map<CardId, string>([
  ['anthropic', 'anthropic'],
  ['openai', 'openai'],
  ['google', 'google'],
  ['xai', 'x-ai'],
  ['deepseek', 'deepseek'],
  ['minimax', 'minimax'],
  ['mistral', 'mistralai'],
  ['kimi', 'moonshotai'],
  ['glm', 'z-ai'],
])

export function priceRoute(
  { runtimeId, provider }: { runtimeId?: string; provider?: string },
  here: Pick<LocalRuntimeState, 'userId' | 'deviceId' | 'customProviders'> | null,
  card?: CardId,
): PriceRoute | undefined {
  // `local_user_device`, then the program unless it is Claude Code: see localAgentId.
  const local = runtimeId?.startsWith('local_') ? runtimeId.split('_') : undefined
  const program = local ? (local[3] ?? 'claude-code') : provider

  if (program === 'opencode') return { seller: 'prefixed' }
  if (card === 'openrouter') return { seller: 'openrouter' }
  const maker = card ? CARD_MAKERS.get(card) : ACCOUNT_MAKERS.get(program ?? '')

  if (!maker) return
  if (!card && local) {
    // Only this computer says whether the program was given a provider of its own.
    const own: Record<string, unknown> = here?.customProviders ?? {}

    if (local[1] !== here?.userId || local[2] !== here?.deviceId || own[program ?? '']) return
  }

  return { seller: 'maker', maker }
}

/** `rates` when published for this route; `variable` when it is, but has no single one. */
export function publicPrice(
  { provider, prices, variablePrice }: CatalogModel,
  { value }: ModelChoice,
  route: PriceRoute | undefined,
): { rates?: ModelPrice; variable?: boolean } {
  const parts = value.split('/')
  const prefixed = route?.seller === 'prefixed'

  if (route?.seller === 'openrouter' || (prefixed && parts[0]?.toLowerCase() === 'openrouter'))
    return variablePrice ? { variable: true } : { rates: prices?.openRouter }
  const direct = prefixed
    ? parts.length === 2
    : route?.seller === 'maker' && route.maker === provider && parts.length === 1

  return direct ? { rates: prices?.direct } : {}
}
