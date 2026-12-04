import { bool, boundedInt, optional, optionalList } from './env'

function estimate(value: string | undefined) {
  if (!value) return null
  const [input = NaN, output = NaN, ...rest] = value.split(':').map((part) => Number(part.trim()))

  if (rest.length > 0 || ![input, output].every((price) => Number.isFinite(price) && price >= 0)) {
    throw new TypeError('MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK must be <input>:<output>')
  }

  return { input, output }
}

/** One name the app shows and asks for, and the gateway route it stands for. */
export type MexericaAiRoute = { id: string; route: string }

/**
 * IA do Mexerica: the backend forwards Chat Completions to the deployment's Cloudflare AI
 * Gateway, stamped with who asked. Off unless MEXERICA_AI_GATEWAY is true and the URL, token and
 * at least one route are set, so a self-hosted server never offers it by accident.
 */
export function mexericaAiGatewayConfig() {
  const routes = optionalList('MEXERICA_AI_GATEWAY_ROUTES').flatMap((entry): MexericaAiRoute[] => {
    const [id, route = id] = entry.split('=').map((part) => part.trim())

    return id && route ? [{ id, route }] : []
  })
  let url = optional('MEXERICA_AI_GATEWAY_URL')

  while (url?.endsWith('/')) url = url.slice(0, -1)

  const token = optional('MEXERICA_AI_GATEWAY_TOKEN')

  return {
    enabled: bool('MEXERICA_AI_GATEWAY', false) && Boolean(url && token) && routes.length > 0,
    url: url ?? '',
    token: token ?? '',
    routes,
    dailyRequestsPerPerson: boundedInt('MEXERICA_AI_GATEWAY_DAILY_REQUESTS', 200, {
      min: 1,
      max: 1_000_000,
    }),
    /** USD per million input and output tokens, for the usage record's estimate; unset is none. */
    estimate: estimate(optional('MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK')),
  }
}
