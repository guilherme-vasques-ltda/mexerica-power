import { gatewayRequest } from '@/mexerica/ai-gateway-request'

import { GATEWAY_HEADER, redactor } from './settings'

import type { EvalConfig } from './settings'

// A conservative estimate without a tokenizer: about four characters make a token in English and
// Portuguese, so three per token overstates the input, which is the safe side for a spending cap.
export const estimateTokens = (text: string) => Math.ceil(text.length / 3) + 4

export type Message = { role: 'system' | 'user'; content: string }

export const messagesTokens = (messages: Message[]) =>
  messages.reduce((sum, message) => sum + estimateTokens(message.content), 0)

export class BudgetStop extends Error {}

export class Budget {
  spentUsd = 0
  gatewayUsd = 0
  inputTokens = 0
  outputTokens = 0
  calls = 0

  constructor(private config: Pick<EvalConfig, 'maxUsd' | 'price'>) {}

  usd(input: number, output: number) {
    return (input * this.config.price.input + output * this.config.price.output) / 1_000_000
  }

  /** Whether `worstUsd` more still fits under the cap. */
  fits(worstUsd: number) {
    return this.spentUsd + worstUsd <= this.config.maxUsd
  }

  /** Throws before a call whose worst case would take the total past the cap. */
  reserve(inputTokens: number, maxOutput: number) {
    if (!this.fits(this.usd(inputTokens, maxOutput)))
      throw new BudgetStop('the next call could pass AGENT_EVAL_MAX_USD')
  }

  /** Counts a call; the cap uses the larger of the usage price and the gateway's own cost. */
  add(usd: number, gatewayUsd: number | null, input: number, output: number) {
    this.calls += 1
    this.inputTokens += input
    this.outputTokens += output
    this.gatewayUsd += gatewayUsd ?? 0
    this.spentUsd += Math.max(usd, gatewayUsd ?? 0)
  }
}

export type CallResult = {
  text: string
  inputTokens: number
  outputTokens: number
  usd: number
  gatewayUsd: number | null
  usageMissing: boolean
}

export type Chat = (model: string, messages: Message[], maxTokens: number) => Promise<CallResult>

type Completion = {
  choices?: { message?: { content?: string | null } }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

function endpoint(url: string) {
  let base = url

  while (base.endsWith('/')) base = base.slice(0, -1)

  return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
}

function poster(config: EvalConfig, fetcher: typeof fetch) {
  const url = endpoint(config.url)

  return (body: string) => {
    const signal = AbortSignal.timeout(180_000)

    if (config.authHeader === GATEWAY_HEADER)
      return gatewayRequest(url, config.token, body, { fetch: fetcher, signal })

    return fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.token}` },
      redirect: 'error',
      body,
      signal,
    })
  }
}

type Params = { temperature: boolean; maxField: 'max_tokens' | 'max_completion_tokens' }

/** Some models refuse temperature or want max_completion_tokens: adapts once to each. */
function adapted(params: Params, status: number, raw: string) {
  if (status !== 400) return false
  if (params.temperature && raw.toLowerCase().includes('temperature')) {
    params.temperature = false

    return true
  }
  if (params.maxField === 'max_tokens' && raw.includes('max_tokens')) {
    params.maxField = 'max_completion_tokens'

    return true
  }

  return false
}

function counted(data: Completion, worstInput: number, maxTokens: number) {
  const input = data.usage?.prompt_tokens
  const output = data.usage?.completion_tokens
  const usageMissing = typeof input !== 'number' || typeof output !== 'number'

  // Without usage the call is charged at its worst case, never at nothing.
  return {
    inputTokens: usageMissing ? worstInput : input,
    outputTokens: usageMissing ? maxTokens : output,
    usageMissing,
  }
}

/** One Chat Completions client under the cap: every call is reserved first and then counted. */
export function chatClient(
  config: EvalConfig,
  budget: Budget,
  fetcher: typeof fetch = fetch,
): Chat {
  const post = poster(config, fetcher)
  const redact = redactor(config)
  const params: Params = { temperature: true, maxField: 'max_tokens' }

  const send = async (body: string) => {
    try {
      return await post(body)
    } catch (error) {
      throw new Error(redact(`request failed: ${String(error)}`), { cause: error })
    }
  }

  return async (model, messages, maxTokens) => {
    const worstInput = messagesTokens(messages)

    for (let attempt = 0; ; attempt++) {
      budget.reserve(worstInput, maxTokens)
      const response = await send(
        JSON.stringify({
          model,
          messages,
          [params.maxField]: maxTokens,
          ...(params.temperature ? { temperature: 0 } : {}),
        }),
      )
      const raw = await response.text()

      if (!response.ok) {
        if (adapted(params, response.status, raw)) continue
        if ((response.status === 429 || response.status >= 500) && attempt < 3) {
          await Bun.sleep(2000 * (attempt + 1))
          continue
        }
        throw new Error(redact(`HTTP ${response.status}: ${raw.slice(0, 300)}`))
      }
      const data = JSON.parse(raw) as Completion
      const tokens = counted(data, worstInput, maxTokens)
      const header = Number.parseFloat(response.headers.get('cf-aig-cost') ?? '')
      const gatewayUsd = Number.isFinite(header) ? header : null
      const usd = budget.usd(tokens.inputTokens, tokens.outputTokens)

      budget.add(usd, gatewayUsd, tokens.inputTokens, tokens.outputTokens)

      return { text: data.choices?.[0]?.message?.content ?? '', ...tokens, usd, gatewayUsd }
    }
  }
}
