import { BudgetStop, messagesTokens } from './client'
import { answerMessages, judgeMessages, parseVerdict } from './judge'
import { redactor } from './settings'

import type { Budget, CallResult, Chat } from './client'
import type { Verdict } from './judge'
import type { EvalConfig } from './settings'
import type { Scenario, ScenarioKind } from '@/mexerica/agent-prompt/scenarios'

export const VARIANTS = ['antes', 'depois'] as const
export type Variant = (typeof VARIANTS)[number]

export type Call = Omit<CallResult, 'text'>

export type VariantResult = {
  systemPromptChars: number
  answer?: string
  words?: number
  chars?: number
  answerCall?: Call
  judge?: Verdict | 'juiz falhou'
  judgeCalls: Call[]
  judgeRaw: string[]
  /** Why the answer came back empty; such an answer is not judged. */
  noAnswer?: string
  /** Why the judge's last try was empty, when it was. */
  judgeNote?: string
  error?: string
}

export type ScenarioStatus =
  'comparado' | 'sem resposta' | 'juiz falhou' | 'parado pelo teto' | 'erro'

export type ScenarioResult = {
  id: string
  title: string
  kind: ScenarioKind
  judgeOrder: Variant[]
  status: ScenarioStatus
  variants: Record<Variant, VariantResult>
}

export type EvalResults = {
  startedAt: string
  finishedAt?: string
  seed: number
  models: { answer: string; judge: string }
  maxUsd: number
  usdPerMTok: { input: number; output: number }
  extraBody: Record<string, unknown>
  stopped: string | null
  scenarios: ScenarioResult[]
  skipped: string[]
  totals: {
    usd: number
    gatewayUsd: number
    providerUsd: number
    inputTokens: number
    outputTokens: number
    calls: number
  }
}

export type PromptFor = (kind: ScenarioKind, variant: Variant) => Promise<string>

/** A small seeded generator (mulberry32), so the judge's order is the same on every run. */
export function seeded(seed: number) {
  let state = seed >>> 0

  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0
    let t = state

    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)

    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** The worst case of one scenario: both answers and one judge call for each. */
export function scenarioWorst(
  config: EvalConfig,
  scenario: Scenario,
  prompts: Record<Variant, string>,
) {
  const judgeInput = messagesTokens(judgeMessages(scenario, '')) + config.answerMaxTokens

  return VARIANTS.map((variant) => ({
    answerInput: messagesTokens(answerMessages(prompts[variant], scenario)),
    answerOutput: config.answerMaxTokens,
    judgeInput,
    judgeOutput: config.judgeMaxTokens,
  }))
}

const withoutText = ({ text: _text, ...call }: CallResult): Call => call
const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length

type Run = { config: EvalConfig; chat: Chat; scenario: Scenario; entry: ScenarioResult }

async function answerBoth(
  { config, chat, scenario, entry }: Run,
  prompts: Record<Variant, string>,
) {
  for (const variant of VARIANTS) {
    const call = await chat(
      config.model,
      answerMessages(prompts[variant], scenario),
      config.answerMaxTokens,
    )
    const answer = call.text.trim()

    Object.assign(entry.variants[variant], {
      answer,
      words: countWords(answer),
      chars: answer.length,
      answerCall: withoutText(call),
      noAnswer: answer ? undefined : emptyReason(call),
    })
  }
}

/** Why a call came back without text, as far as the response says. */
export function emptyReason(call: CallResult) {
  return [
    'resposta vazia',
    call.finishReason ? `finish_reason=${call.finishReason}` : '',
    call.reasoningTokens ? `${call.reasoningTokens} tokens de raciocínio` : '',
  ]
    .filter(Boolean)
    .join('; ')
}

function statusOf(entry: ScenarioResult): ScenarioStatus {
  const variants = VARIANTS.map((variant) => entry.variants[variant])

  if (variants.some((variant) => variant.noAnswer)) return 'sem resposta'
  if (variants.some((variant) => variant.judge === 'juiz falhou')) return 'juiz falhou'

  return 'comparado'
}

// The judge never learns which variant it reads, and reads them in a seeded random order. Invalid
// JSON gets one more try; after that the answer has no grade rather than an invented one.
async function judgeBlind({ config, chat, scenario, entry }: Run) {
  for (const variant of entry.judgeOrder) {
    const target = entry.variants[variant]
    const messages = judgeMessages(scenario, target.answer ?? '')

    for (let attempt = 0; attempt < 2 && !target.judge; attempt++) {
      const call = await chat(config.judgeModel, messages, config.judgeMaxTokens)

      target.judgeCalls.push(withoutText(call))
      target.judgeRaw.push(call.text)
      target.judge = parseVerdict(call.text, scenario.expect.length) ?? undefined
      target.judgeNote = call.text.trim() ? undefined : emptyReason(call)
    }
    target.judge ??= 'juiz falhou'
  }
}

const emptyVariant = (prompt: string): VariantResult => ({
  systemPromptChars: prompt.length,
  judgeCalls: [],
  judgeRaw: [],
})

// A scenario with an empty answer is out of the comparison, so neither side is judged.
async function compare(run: Run, prompts: Record<Variant, string>) {
  await answerBoth(run, prompts)
  if (!VARIANTS.some((variant) => run.entry.variants[variant].noAnswer)) await judgeBlind(run)

  return statusOf(run.entry)
}

function worstUsd(
  config: EvalConfig,
  budget: Budget,
  scenario: Scenario,
  prompts: Record<Variant, string>,
) {
  return scenarioWorst(config, scenario, prompts).reduce(
    (sum, call) =>
      sum +
      budget.usd(call.answerInput, call.answerOutput) +
      budget.usd(call.judgeInput, call.judgeOutput),
    0,
  )
}

/** Every scenario, both variants, each answer judged blind; stops at the cap or an API error. */
export async function runEval(options: {
  config: EvalConfig
  scenarios: Scenario[]
  promptFor: PromptFor
  chat: Chat
  budget: Budget
  log?: (line: string) => void
}): Promise<EvalResults> {
  const { config, chat, budget, log } = options
  const redact = redactor(config)
  const random = seeded(config.seed)
  const results: EvalResults = {
    startedAt: new Date().toISOString(),
    seed: config.seed,
    models: { answer: config.model, judge: config.judgeModel },
    maxUsd: config.maxUsd,
    usdPerMTok: config.price,
    extraBody: config.extraBody,
    stopped: null,
    scenarios: [],
    skipped: [],
    totals: { usd: 0, gatewayUsd: 0, providerUsd: 0, inputTokens: 0, outputTokens: 0, calls: 0 },
  }

  for (const scenario of options.scenarios) {
    const judgeOrder: Variant[] = random() < 0.5 ? ['antes', 'depois'] : ['depois', 'antes']
    const prompts = {
      antes: await options.promptFor(scenario.kind, 'antes'),
      depois: await options.promptFor(scenario.kind, 'depois'),
    }
    const worst = worstUsd(config, budget, scenario, prompts)

    // A scenario starts only when both its answers and judges fit, so no pair is left half done.
    if (results.stopped || !budget.fits(worst)) {
      results.stopped ??= 'teto'
      results.skipped.push(scenario.id)
      log?.(
        `${scenario.id}: ${results.stopped === 'teto' ? 'parado pelo teto' : 'parado por erro'}`,
      )
      continue
    }
    const entry: ScenarioResult = {
      id: scenario.id,
      title: scenario.title,
      kind: scenario.kind,
      judgeOrder,
      status: 'comparado',
      variants: { antes: emptyVariant(prompts.antes), depois: emptyVariant(prompts.depois) },
    }
    const run = { config, chat, scenario, entry }

    results.scenarios.push(entry)
    try {
      entry.status = await compare(run, prompts)
      log?.(`${scenario.id}: ${entry.status}`)
    } catch (error) {
      const stop =
        error instanceof BudgetStop ? 'teto' : `erro: ${redact((error as Error).message)}`

      for (const variant of VARIANTS) entry.variants[variant].error ??= stop
      results.stopped = stop
      entry.status = stop === 'teto' ? 'parado pelo teto' : 'erro'
      log?.(`${scenario.id}: ${entry.status}`)
    }
  }

  results.finishedAt = new Date().toISOString()
  results.totals = {
    usd: budget.spentUsd,
    gatewayUsd: budget.gatewayUsd,
    providerUsd: budget.providerUsd,
    inputTokens: budget.inputTokens,
    outputTokens: budget.outputTokens,
    calls: budget.calls,
  }

  return results
}
