import { BudgetStop, messagesTokens } from './client'
import { answerMessages, judgeMessages, parseVerdict } from './judge'
import { VARIANTS, isValid, validCounts } from './results'
import { redactor } from './settings'

import type { Budget, CallResult, Chat } from './client'
import type {
  Call,
  EvalResults,
  PromptFor,
  Sample,
  ScenarioResult,
  ScenarioStatus,
  Variant,
  VariantResult,
} from './results'
import type { EvalConfig } from './settings'
import type { Scenario } from '@/mexerica/agent-prompt/scenarios'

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

/** The worst case of one scenario: every sample of both answers and one judge call for each. */
export function scenarioWorst(
  config: EvalConfig,
  scenario: Scenario,
  prompts: Record<Variant, string>,
) {
  const judgeInput = messagesTokens(judgeMessages(scenario, '')) + config.answerMaxTokens
  const sample = VARIANTS.map((variant) => ({
    answerInput: messagesTokens(answerMessages(prompts[variant], scenario)),
    answerOutput: config.answerMaxTokens,
    judgeInput,
    judgeOutput: config.judgeMaxTokens,
  }))

  return Array.from({ length: config.samples }, () => sample).flat()
}

const withoutText = ({ text: _text, ...call }: CallResult): Call => call
const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length

type Run = { config: EvalConfig; chat: Chat; scenario: Scenario; entry: ScenarioResult }

const emptySample = (): Sample => ({ judgeCalls: [], judgeRaw: [] })

async function answer({ config, chat, scenario }: Run, prompt: string): Promise<Sample> {
  const call = await chat(
    config.model,
    answerMessages(prompt, scenario),
    config.answerMaxTokens,
    config.answerTemperature,
  )
  const text = call.text.trim()

  return {
    ...emptySample(),
    answer: text,
    words: countWords(text),
    chars: text.length,
    answerCall: withoutText(call),
    failedCheck: (text && scenario.failsWhen?.(text)) || undefined,
    noAnswer: text ? undefined : emptyReason(call),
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

// The scenario is compared when each variant has at least one valid sample.
function statusOf(entry: ScenarioResult): ScenarioStatus {
  const lacking = VARIANTS.map((variant) => entry.variants[variant].samples).filter(
    (samples) => !samples.some(isValid),
  )

  if (!lacking.length) return 'comparado'

  return lacking.some((samples) => samples.some((sample) => sample.noAnswer))
    ? 'sem resposta'
    : 'juiz falhou'
}

// The judge never learns which variant it reads, and reads them in a seeded random order. Invalid
// JSON gets one more try; after that the answer has no grade rather than an invented one.
async function judge({ config, chat, scenario }: Run, target: Sample) {
  const messages = judgeMessages(scenario, target.answer ?? '')

  for (let attempt = 0; attempt < 2 && !target.judge; attempt++) {
    const call = await chat(config.judgeModel, messages, config.judgeMaxTokens, 0)

    target.judgeCalls.push(withoutText(call))
    target.judgeRaw.push(call.text)
    target.judge = parseVerdict(call.text, scenario.expect.length) ?? undefined
    target.judgeNote = call.text.trim() ? undefined : emptyReason(call)
  }
  target.judge ??= 'juiz falhou'
  if (target.failedCheck && target.judge !== 'juiz falhou')
    target.judge.expect = target.judge.expect.map(({ item }) => ({
      item,
      nota: 'nao_cumpriu',
      motivo: 'A conferência automática reprovou a resposta.',
    }))
}

// A pair with an empty answer is out of the comparison, so neither of its answers is judged.
async function compare(run: Run, prompts: Record<Variant, string>) {
  const { variants, judgeOrders } = run.entry

  for (const order of judgeOrders) {
    const pair = {} as Record<Variant, Sample>

    for (const variant of VARIANTS) {
      pair[variant] = await answer(run, prompts[variant])
      variants[variant].samples.push(pair[variant])
    }
    if (VARIANTS.some((variant) => pair[variant].noAnswer)) continue
    for (const variant of order) await judge(run, pair[variant])
  }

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

const emptyVariant = (prompt: string): VariantResult => ({
  ...emptySample(),
  systemPromptChars: prompt.length,
  samples: [],
})

function logLine(entry: ScenarioResult, samples: number) {
  return samples > 1 && entry.status !== 'parado pelo teto' && entry.status !== 'erro'
    ? `${entry.id}: ${entry.status} (amostras válidas: ${validCounts(entry, samples)})`
    : `${entry.id}: ${entry.status}`
}

const temperatureApplied = (scenarios: ScenarioResult[]) =>
  scenarios.every((entry) =>
    VARIANTS.every((variant) =>
      entry.variants[variant].samples.every((sample) => sample.answerCall?.temperature !== null),
    ),
  )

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
    samples: config.samples,
    answerTemperature: config.answerTemperature,
    temperatureApplied: true,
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
    const judgeOrders = Array.from({ length: config.samples }, (): Variant[] =>
      random() < 0.5 ? ['antes', 'depois'] : ['depois', 'antes'],
    )
    const prompts = {
      antes: await options.promptFor(scenario.kind, 'antes', scenario.id),
      depois: await options.promptFor(scenario.kind, 'depois', scenario.id),
    }
    const worst = worstUsd(config, budget, scenario, prompts)

    // A scenario starts only when all its answers and judges fit, so no pair is left half done.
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
      judgeOrder: judgeOrders[0] ?? [],
      judgeOrders,
      status: 'comparado',
      variants: { antes: emptyVariant(prompts.antes), depois: emptyVariant(prompts.depois) },
    }
    const run = { config, chat, scenario, entry }

    results.scenarios.push(entry)
    try {
      entry.status = await compare(run, prompts)
    } catch (error) {
      const stop =
        error instanceof BudgetStop ? 'teto' : `erro: ${redact((error as Error).message)}`

      for (const variant of VARIANTS) entry.variants[variant].error ??= stop
      results.stopped = stop
      entry.status = stop === 'teto' ? 'parado pelo teto' : 'erro'
    }
    for (const variant of VARIANTS)
      Object.assign(entry.variants[variant], entry.variants[variant].samples[0])
    log?.(logLine(entry, config.samples))
  }

  results.finishedAt = new Date().toISOString()
  results.temperatureApplied = temperatureApplied(results.scenarios)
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
