import { bool, boundedFloat, boundedInt, optional, optionalList } from './env'

export type MexericaWebsearchSettings = {
  enabled: boolean
  turnCapUsd: number
  taskCapUsd: number
  maxCallsPerTurn: number
  timeoutMs: number
  maxResponseBytes: number
  blockedDomains: string[]
  allowedDomains: string[]
  enabledRecipes: string[]
  paidFallback: boolean
  keys: {
    brave?: string
    tavily?: string
  }
}

const DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/
const RECIPE_RE = /^[a-z0-9-]+$/
const DIRECT_SEARCH_MAX_COST_USD = 5

export const DIRECT_SEARCH_MAX_COST_MICROS = DIRECT_SEARCH_MAX_COST_USD * 1_000_000

function normalizeDomainRule(raw: string, envKey: string): string {
  let rule = raw.trim().toLowerCase()

  if (rule.startsWith('*.')) rule = rule.slice(2)
  while (rule.startsWith('.')) rule = rule.slice(1)
  while (rule.endsWith('.')) rule = rule.slice(0, -1)
  if (rule.startsWith('www.')) rule = rule.slice(4)

  if (!rule || !DOMAIN_RE.test(rule)) {
    throw new TypeError(`${envKey} contains an invalid domain entry: ${JSON.stringify(raw)}`)
  }

  return rule
}

function normalizeRecipeName(raw: string): string {
  const name = raw.trim().toLowerCase()

  if (!RECIPE_RE.test(name)) {
    throw new TypeError(
      `MEXERICA_WEBSEARCH_ENABLED_RECIPES contains an invalid recipe name: ${JSON.stringify(raw)}`,
    )
  }

  return name
}

/**
 * Declarative web/social search settings (MEP-899). Disabled by default until controlled rollout;
 * all paid fallback keys are optional and gated by `paidFallback` + per-turn/task USD caps.
 */
export function mexericaWebsearchConfig(): MexericaWebsearchSettings {
  const brave = optional('MEXERICA_WEBSEARCH_BRAVE_API_KEY')
  const tavily = optional('MEXERICA_WEBSEARCH_TAVILY_API_KEY')

  return {
    enabled: bool('MEXERICA_WEBSEARCH', false),
    turnCapUsd: boundedFloat('MEXERICA_WEBSEARCH_TURN_CAP_USD', 0.02, { min: 0, max: 5 }),
    taskCapUsd: boundedFloat('MEXERICA_WEBSEARCH_TASK_CAP_USD', 0.1, { min: 0, max: 25 }),
    maxCallsPerTurn: boundedInt('MEXERICA_WEBSEARCH_MAX_CALLS_PER_TURN', 8, { min: 1, max: 50 }),
    timeoutMs: boundedInt('MEXERICA_WEBSEARCH_TIMEOUT_MS', 15_000, { min: 1000, max: 60_000 }),
    maxResponseBytes: boundedInt('MEXERICA_WEBSEARCH_MAX_RESPONSE_BYTES', 1_048_576, {
      min: 16_384,
      max: 5_242_880,
    }),
    blockedDomains: optionalList('MEXERICA_WEBSEARCH_BLOCKED_DOMAINS').map((entry) =>
      normalizeDomainRule(entry, 'MEXERICA_WEBSEARCH_BLOCKED_DOMAINS'),
    ),
    allowedDomains: optionalList('MEXERICA_WEBSEARCH_ALLOWED_DOMAINS').map((entry) =>
      normalizeDomainRule(entry, 'MEXERICA_WEBSEARCH_ALLOWED_DOMAINS'),
    ),
    enabledRecipes: optionalList('MEXERICA_WEBSEARCH_ENABLED_RECIPES').map(normalizeRecipeName),
    paidFallback: bool('MEXERICA_WEBSEARCH_PAID_FALLBACK', false),
    keys: {
      ...(brave ? { brave } : {}),
      ...(tavily ? { tavily } : {}),
    },
  }
}

export function mexericaDirectSearchConfig() {
  const teamCaps = new Map<string, number>()

  for (const entry of optionalList('MEXERICA_WEBSEARCH_DIRECT_TEAM_CAPS')) {
    const match = /^([a-f0-9]{24})=(\d{1,2})(?:\.(\d{1,6}))?$/u.exec(entry)
    const teamId = match?.[1]
    const usd = match ? Number(`${match[2]}.${match[3] ?? '0'}`) : Number.NaN

    if (!teamId || usd > DIRECT_SEARCH_MAX_COST_USD || teamCaps.has(teamId))
      throw new TypeError('Invalid MEXERICA_WEBSEARCH_DIRECT_TEAM_CAPS')
    teamCaps.set(teamId, Math.floor(usd * 1_000_000))
  }

  return {
    enabled: bool('MEXERICA_WEBSEARCH', true),
    installationCapMicros: Math.floor(
      boundedFloat('MEXERICA_WEBSEARCH_DIRECT_REQUEST_CAP_USD', DIRECT_SEARCH_MAX_COST_USD, {
        min: 0,
        max: DIRECT_SEARCH_MAX_COST_USD,
      }) * 1_000_000,
    ),
    teamCaps,
  }
}

// Source: https://platform.claude.com/docs/en/about-claude/pricing
// Limits: https://platform.claude.com/docs/en/models/haiku-4-5/overview
// https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons
// https://platform.claude.com/docs/en/api/messages/create
// https://platform.claude.com/docs/en/api/versioning
export const anthropicPublicSearchPricing = {
  revision: 'anthropic-direct-2026-12-20',
  anthropicVersion: '2026-10-21',
  reviewedAt: Date.UTC(2026, 11, 20),
  expiresAt: Date.UTC(2027, 0, 20),
  searchCostMicros: 10_000,
  // Include the initial sample as well as all ten documented server-tool iterations.
  maxSamples: 11,
  maxOutputTokensPerSample: 512,
  models: [
    {
      model: 'claude-haiku-4-5-20251001',
      contextTokens: 200_000,
      inputMicrosPerMillion: 1_000_000,
      outputMicrosPerMillion: 5_000_000,
    },
  ],
} as const
