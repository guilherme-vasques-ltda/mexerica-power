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
  extraBody: Record<string, unknown>
  seed: number
  /** Answers per variant in each scenario, each judged on its own. */
  samples: number
  /** The answers' temperature; the judge always runs at 0. */
  answerTemperature: number
}

/** A sensible ceiling for one call's output, so a typo cannot reserve a fortune. */
export const MAX_OUTPUT_TOKENS = 32_000
export const MAX_SAMPLES = 10
/** What the script sets on every call itself; the extra body cannot change these. */
const RESERVED_KEYS = [
  'model',
  'messages',
  'max_tokens',
  'max_completion_tokens',
  'stream',
  'temperature',
]

type Env = Record<string, string | undefined>

/** `<input>:<output>` in USD per million tokens, or null when it is not two numbers. */
function parsePrice(value = '') {
  const [input, output, ...rest] = value.split(':').map((part) => part.trim())

  if (rest.length || !input || !output) return null
  const price = { input: Number(input), output: Number(output) }

  return price.input >= 0 && price.output >= 0 ? price : null
}

const positive = (value: number) => Number.isFinite(value) && value > 0
const tokenLimit = (value: number) =>
  Number.isInteger(value) && value > 0 && value <= MAX_OUTPUT_TOKENS

/** AGENT_EVAL_EXTRA_BODY: a JSON object, or the reason it is not one that may be used. */
function parseExtraBody(value = ''): Record<string, unknown> | string {
  if (!value.trim()) return {}
  let data: unknown

  try {
    data = JSON.parse(value)
  } catch {
    return 'AGENT_EVAL_EXTRA_BODY must be valid JSON'
  }
  if (!data || typeof data !== 'object' || Array.isArray(data))
    return 'AGENT_EVAL_EXTRA_BODY must be a JSON object'
  const reserved = RESERVED_KEYS.filter((key) => key in data)

  return reserved.length
    ? `AGENT_EVAL_EXTRA_BODY cannot set ${reserved.join(', ')}`
    : (data as Record<string, unknown>)
}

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
    tokenLimit(config.answerMaxTokens)
      ? ''
      : `AGENT_EVAL_ANSWER_MAX_TOKENS must be an integer from 1 to ${MAX_OUTPUT_TOKENS}`,
    tokenLimit(config.judgeMaxTokens)
      ? ''
      : `AGENT_EVAL_JUDGE_MAX_TOKENS must be an integer from 1 to ${MAX_OUTPUT_TOKENS}`,
    Number.isInteger(config.samples) && config.samples >= 1 && config.samples <= MAX_SAMPLES
      ? ''
      : `AGENT_EVAL_SAMPLES (or --samples) must be an integer from 1 to ${MAX_SAMPLES}`,
    config.answerTemperature >= 0 && config.answerTemperature <= 2
      ? ''
      : 'AGENT_EVAL_ANSWER_TEMPERATURE must be a number from 0 to 2',
    ...required.map(([value, message]) => (value ? '' : message)),
  ].filter(Boolean)
}

const outputLimits = (env: Env) => ({
  answerMaxTokens: Number(env.AGENT_EVAL_ANSWER_MAX_TOKENS ?? '700'),
  judgeMaxTokens: Number(env.AGENT_EVAL_JUDGE_MAX_TOKENS ?? '500'),
})

// Several samples at temperature 0 would come out nearly the same, so they default to some variation.
function sampling(env: Env) {
  const samples = Number(env.AGENT_EVAL_SAMPLES ?? '1')
  const answerTemperature = Number(env.AGENT_EVAL_ANSWER_TEMPERATURE ?? (samples > 1 ? '0.7' : '0'))

  return { samples, answerTemperature }
}

/** The run's settings, read from the environment by name. Nothing here is ever printed. */
export function readConfig(env: Env, dryRun: boolean): EvalConfig {
  const price = parsePrice(env.AGENT_EVAL_USD_PER_MTOK)
  const extraBody = parseExtraBody(env.AGENT_EVAL_EXTRA_BODY)
  const config: EvalConfig = {
    url: env.AGENT_EVAL_URL ?? env.MEXERICA_AI_GATEWAY_URL ?? '',
    token: env.AGENT_EVAL_TOKEN ?? env.MEXERICA_AI_GATEWAY_TOKEN ?? '',
    authHeader: (env.AGENT_EVAL_AUTH_HEADER ?? GATEWAY_HEADER).toLowerCase(),
    model: env.AGENT_EVAL_MODEL ?? '',
    judgeModel: env.AGENT_EVAL_JUDGE_MODEL ?? env.AGENT_EVAL_MODEL ?? '',
    maxUsd: Number(env.AGENT_EVAL_MAX_USD ?? '2'),
    price: price ?? { input: 0, output: 0 },
    ...outputLimits(env),
    extraBody: typeof extraBody === 'string' ? {} : extraBody,
    seed: Number(env.AGENT_EVAL_SEED ?? '950'),
    ...sampling(env),
  }
  const found = [
    ...problems(config, price !== null, dryRun),
    ...(typeof extraBody === 'string' ? [extraBody] : []),
  ]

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
