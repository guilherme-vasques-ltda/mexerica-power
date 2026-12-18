export const GATEWAY_HEADER = 'cf-aig-authorization'
const AUTH_HEADERS = [GATEWAY_HEADER, 'authorization']

export type EvalConfig = {
  url: string
  token: string
  authHeader: string
  model: string
  judgeModel: string
  maxUsd: number
  price: { input: number; output: number }
  answerMaxTokens: number
  judgeMaxTokens: number
  seed: number
}

type Env = Record<string, string | undefined>

/** `<input>:<output>` in USD per million tokens, or null when it is not two numbers. */
function parsePrice(value = '') {
  const [input, output, ...rest] = value.split(':').map((part) => part.trim())

  if (rest.length || !input || !output) return null
  const price = { input: Number(input), output: Number(output) }

  return price.input >= 0 && price.output >= 0 ? price : null
}

const positive = (value: number) => Number.isFinite(value) && value > 0

function problems(config: EvalConfig, priceOk: boolean, dryRun: boolean) {
  const required: [string, string][] = dryRun
    ? []
    : [
        [config.url, 'AGENT_EVAL_URL (or MEXERICA_AI_GATEWAY_URL) is not set'],
        [config.token, 'AGENT_EVAL_TOKEN (or MEXERICA_AI_GATEWAY_TOKEN) is not set'],
        [config.model, 'AGENT_EVAL_MODEL is not set'],
      ]

  return [
    priceOk ? '' : 'AGENT_EVAL_USD_PER_MTOK must be <input>:<output> in USD per million tokens',
    positive(config.maxUsd) ? '' : 'AGENT_EVAL_MAX_USD must be a positive number',
    AUTH_HEADERS.includes(config.authHeader)
      ? ''
      : `AGENT_EVAL_AUTH_HEADER must be one of ${AUTH_HEADERS.join(', ')}`,
    Number.isInteger(config.seed) ? '' : 'AGENT_EVAL_SEED must be an integer',
    ...required.map(([value, message]) => (value ? '' : message)),
  ].filter(Boolean)
}

/** The run's settings, read from the environment by name. Nothing here is ever printed. */
export function readConfig(env: Env, dryRun: boolean): EvalConfig {
  const price = parsePrice(env.AGENT_EVAL_USD_PER_MTOK)
  const config: EvalConfig = {
    url: env.AGENT_EVAL_URL ?? env.MEXERICA_AI_GATEWAY_URL ?? '',
    token: env.AGENT_EVAL_TOKEN ?? env.MEXERICA_AI_GATEWAY_TOKEN ?? '',
    authHeader: (env.AGENT_EVAL_AUTH_HEADER ?? GATEWAY_HEADER).toLowerCase(),
    model: env.AGENT_EVAL_MODEL ?? '',
    judgeModel: env.AGENT_EVAL_JUDGE_MODEL ?? env.AGENT_EVAL_MODEL ?? '',
    maxUsd: Number(env.AGENT_EVAL_MAX_USD ?? '2'),
    price: price ?? { input: 0, output: 0 },
    answerMaxTokens: 700,
    judgeMaxTokens: 500,
    seed: Number(env.AGENT_EVAL_SEED ?? '950'),
  }
  const found = problems(config, price !== null, dryRun)

  if (found.length) throw new Error(found.join('\n'))

  return config
}

function hostOf(url: string) {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/** Replaces the address and the token in any text that may reach a file or the terminal. */
export function redactor(config: Pick<EvalConfig, 'url' | 'token'>) {
  const secrets = [config.token, config.url, hostOf(config.url)].filter((value) => value.length > 3)

  return (text: string) => secrets.reduce((out, secret) => out.split(secret).join('[oculto]'), text)
}
