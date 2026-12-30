import type { CallResult } from './client'
import type { Verdict } from './judge'
import type { ScenarioKind } from '@/mexerica/agent-prompt/scenarios'

// What a run records, and how its samples count. See README.md.
export const VARIANTS = ['antes', 'depois'] as const
export type Variant = (typeof VARIANTS)[number]

export type Call = Omit<CallResult, 'text'>

/** One answer of one variant and what the judge made of it. */
export type Sample = {
  answer?: string
  words?: number
  chars?: number
  answerCall?: Call
  judge?: Verdict | 'juiz falhou'
  judgeCalls: Call[]
  judgeRaw: string[]
  /** The scenario's own check found the harm in the answer's text, so no item counts as met. */
  failedCheck?: boolean
  /** Why the answer came back empty; such an answer is not judged. */
  noAnswer?: string
  /** Why the judge's last try was empty, when it was. */
  judgeNote?: string
}

/** Every sample of a variant; the fields of the first are repeated on top, so one sample reads as before. */
export type VariantResult = Sample & {
  systemPromptChars: number
  samples: Sample[]
  error?: string
}

export type ScenarioStatus =
  'comparado' | 'sem resposta' | 'juiz falhou' | 'parado pelo teto' | 'erro'

export type ScenarioResult = {
  id: string
  title: string
  kind: ScenarioKind
  /** The judge's reading order for the first sample; `judgeOrders` has one per sample. */
  judgeOrder: Variant[]
  judgeOrders: Variant[][]
  status: ScenarioStatus
  variants: Record<Variant, VariantResult>
}

export type EvalResults = {
  startedAt: string
  finishedAt?: string
  seed: number
  samples: number
  answerTemperature: number
  /** False when the model refused a temperature and the calls went without one. */
  temperatureApplied: boolean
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

export type PromptFor = (
  kind: ScenarioKind,
  variant: Variant,
  scenarioId: string,
) => Promise<string>

/** A sample counts when it has an answer and a grade. */
export const isValid = (sample: Sample) =>
  !sample.noAnswer && Boolean(sample.judge) && sample.judge !== 'juiz falhou'

/** How many samples of each variant counted, as "antes → depois" when there are several. */
export function validCounts(entry: ScenarioResult, samples: number) {
  return VARIANTS.map(
    (variant) => `${entry.variants[variant].samples.filter(isValid).length} de ${samples}`,
  ).join(' → ')
}
