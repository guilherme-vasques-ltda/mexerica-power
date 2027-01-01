import { bool, boundedFloat, boundedInt, optional, optionalList } from './env'

function estimate(value: string | undefined) {
  if (!value) return null
  const [input = NaN, output = NaN, ...rest] = value.split(':').map((part) => Number(part.trim()))

  if (rest.length > 0 || ![input, output].every((price) => Number.isFinite(price) && price >= 0)) {
    throw new TypeError('MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK must be <input>:<output>')
  }

  return { input, output }
}

/**
 * The worst case of one hosted tool on one request, in USD: what every execution of that tool
 * inside the request may cost in all, charged separately from any token price. A hosted tool is
 * allowed only with one configured, positive and finite — a zero or missing worst case would
 * reserve nothing in USD, however many tokens it is allowed.
 */
export function hostedToolWorstCaseUsd(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return 0
  const usd = Number(value.trim())

  if (!Number.isFinite(usd) || usd < 0) {
    throw new TypeError(
      'MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_USD must be a non-negative number',
    )
  }

  return usd
}
export const MEXERICA_AI_GATEWAY_HOSTS = ['gateway.ai.cloudflare.com']
/** Hosts accepted by MEXERICA_AI_GATEWAY_URL only (never shared with Jev). */
export const MEXERICA_AI_GATEWAY_URL_HOSTS = [...MEXERICA_AI_GATEWAY_HOSTS, 'ai.mexerica.dev']

export type GatewayUrlOptions = {
  hosts?: readonly string[]
  stripChatCompletions?: boolean
}

function trimTrailingSlashes(url: string): string {
  let out = url

  while (out.endsWith('/')) out = out.slice(0, -1)

  return out
}

function isAllowedGatewayUrl(parsed: URL, hosts: readonly string[]): boolean {
  return (
    parsed.protocol === 'https:' &&
    parsed.port === '' &&
    parsed.username === '' &&
    parsed.password === '' &&
    parsed.search === '' &&
    parsed.hash === '' &&
    hosts.includes(parsed.hostname)
  )
}

/** The URL without trailing slashes when it is an HTTPS AI Gateway address; otherwise none. */
export function gatewayUrl(
  value: string | undefined,
  options?: GatewayUrlOptions,
): string | undefined {
  const hosts = options?.hosts ?? MEXERICA_AI_GATEWAY_HOSTS
  let parsed: URL

  try {
    parsed = new URL(value ?? '')
  } catch {
    return undefined
  }
  if (!isAllowedGatewayUrl(parsed, hosts)) return undefined

  const url = trimTrailingSlashes(parsed.href)

  if (options?.stripChatCompletions && url.endsWith('/chat/completions')) {
    return trimTrailingSlashes(url.slice(0, -'/chat/completions'.length))
  }

  return url
}

/** One name the app shows and asks for, and the gateway route it stands for. */
export type MexericaAiRoute = { id: string; route: string; images?: true }

/** A route named `memoria` (or `memoria-…`) only shortens memory searches, never a chat. */
export const chatRoutes = (routes: readonly MexericaAiRoute[]) =>
  routes.filter(({ id }) => !/^memoria(?:-|$)/u.test(id))

/** The names the app accepts, the same rule on both sides: one the app would drop is refused here. */
export const MEXERICA_AI_ROUTE_NAME = /^[\w.:@-]{1,100}$/u

/**
 * IA do Mexerica: the backend forwards Chat Completions to the deployment's Cloudflare AI
 * Gateway, stamped with who asked. Off unless MEXERICA_AI_GATEWAY is true, the URL is an HTTPS
 * AI Gateway address, and the token and at least one route are set, so a self-hosted server never offers it by accident.
 * The cost estimate is required too: without it the server cannot hold the daily spending cap.
 */
export function mexericaAiGatewayConfig() {
  const withImages = new Set(optionalList('MEXERICA_AI_GATEWAY_IMAGE_ROUTES'))
  const routes = optionalList('MEXERICA_AI_GATEWAY_ROUTES').flatMap((entry): MexericaAiRoute[] => {
    const [id, route = id] = entry.split('=').map((part) => part.trim())

    if (!id || !route) return []
    if (!MEXERICA_AI_ROUTE_NAME.test(id)) {
      throw new TypeError(
        'MEXERICA_AI_GATEWAY_ROUTES names may use only letters, digits and . _ : @ -, up to 100',
      )
    }

    return [{ id, route, ...(withImages.has(id) ? { images: true as const } : {}) }]
  })
  const url = gatewayUrl(optional('MEXERICA_AI_GATEWAY_URL'), {
    hosts: MEXERICA_AI_GATEWAY_URL_HOSTS,
    stripChatCompletions: true,
  })
  const token = optional('MEXERICA_AI_GATEWAY_TOKEN')
  const price = estimate(optional('MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK'))

  return {
    enabled:
      bool('MEXERICA_AI_GATEWAY', false) && Boolean(url && token && price) && routes.length > 0,
    url: url ?? '',
    token: token ?? '',
    routes,
    /** User ids allowed with no right of their own, such as the test team; empty is nobody. */
    allowedUsers: optionalList('MEXERICA_AI_GATEWAY_ALLOWED_USERS'),
    dailyRequestsPerPerson: boundedInt('MEXERICA_AI_GATEWAY_DAILY_REQUESTS', 200, {
      min: 1,
      max: 1_000_000,
    }),
    /** Tokens one person may use per UTC day; a request starts only while the person is below it. */
    dailyTokensPerPerson: boundedInt('MEXERICA_AI_GATEWAY_DAILY_TOKENS', 1_000_000, {
      min: 1_000,
      max: 10_000_000_000,
    }),
    /** The longest answer one request may ask for, in tokens; every request is held to it. */
    maxOutputTokens: boundedInt('MEXERICA_AI_GATEWAY_MAX_OUTPUT_TOKENS', 16_384, {
      min: 256,
      max: 1_000_000,
    }),
    /** The most input tokens one image may use on any route that takes them, held for each. */
    imageTokens: boundedInt('MEXERICA_AI_GATEWAY_IMAGE_TOKENS', 10_000, { min: 1, max: 1_000_000 }),
    /** Estimated USD the whole server may spend per UTC day; at it, the offer is withdrawn. */
    dailyUsd: boundedFloat('MEXERICA_AI_GATEWAY_DAILY_USD', 20, { min: 0.01, max: 1_000_000 }),
    /** USD per million input and output tokens, for the usage record's estimate and the cap. */
    estimate: price,
    /** Whether to shorten eligible old client tool results in large outbound requests. */
    l2Prune: bool('MEXERICA_AI_GATEWAY_L2_PRUNE', false),
    /** Whether to move volatile blocks out of the system prompt for KV-cache prefix stability. */
    stablePrefix: bool('MEXERICA_AI_GATEWAY_STABLE_PREFIX', false),
    /**
     * Whether a request may carry a tool the provider runs inside it (search and the like). Off by
     * default: such a tool can spend beyond the request's own tokens, so it is refused unless the
     * server turns it on with both worst cases below held — a positive USD amount per hosted tool
     * and a positive token count. With either missing the flag does not hold.
     */
    hostedTools:
      bool('MEXERICA_AI_GATEWAY_HOSTED_TOOLS', false) &&
      hostedToolWorstCaseUsd(optional('MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_USD')) > 0 &&
      boundedInt('MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_TOKENS', 0, {
        min: 0,
        max: 10_000_000_000,
      }) > 0,
    /**
     * The most tokens, at the output price, one hosted tool on one request may use, for the
     * per-person token cap. Above the daily token cap a hosted request never fits and is refused.
     */
    hostedToolWorstCaseTokens: boundedInt('MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_TOKENS', 0, {
      min: 0,
      max: 10_000_000_000,
    }),
    /**
     * The most USD one hosted tool on one request may cost in all — every execution of it inside
     * that request — held against the daily USD cap per hosted tool carried. Required, positive
     * and finite, for hosted tools to be allowed at all: without it nothing in USD is reserved
     * for them, whatever the token price says.
     */
    hostedToolWorstCaseUsd: hostedToolWorstCaseUsd(
      optional('MEXERICA_AI_GATEWAY_HOSTED_TOOL_WORST_CASE_USD'),
    ),
  }
}
