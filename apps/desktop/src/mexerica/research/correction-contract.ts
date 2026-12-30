import { RESEARCH_SERVICES } from './contract'

import type { ResearchService } from './contract'
import type { CorrectionRequest } from '../../../shared/mexerica/research.ts'

export type { CorrectionRequest } from '../../../shared/mexerica/research.ts'

const states = ['ready', 'reading', 'changed', 'unavailable', 'unchanged', 'interrupted'] as const
const verdicts = ['supported', 'contradiction', 'unproven'] as const

export type CorrectionEvidence = {
  status: (typeof verdicts)[number]
  excerpt?: string
  checkedAt: string
  calls: 0 | 1
  usageUnknown?: true
}

export type CorrectionAnswer = {
  state: (typeof states)[number]
  service?: ResearchService
  url?: string
  first?: CorrectionEvidence
  second?: CorrectionEvidence
}

const unexpected = () => new Error('Unexpected correction answer')

function evidenceOf(value: unknown): CorrectionEvidence | undefined {
  if (value === undefined) return undefined
  const sent = value as Record<string, unknown> | null
  const status = verdicts.find((one) => one === sent?.status)
  const { checkedAt, calls, excerpt, usageUnknown } = sent ?? {}

  if (
    !status ||
    typeof checkedAt !== 'string' ||
    !Number.isFinite(Date.parse(checkedAt)) ||
    (calls !== 0 && calls !== 1) ||
    (status !== 'unproven' && (typeof excerpt !== 'string' || !excerpt.trim()))
  )
    throw unexpected()

  return {
    status,
    checkedAt,
    calls,
    ...(status !== 'unproven' && typeof excerpt === 'string' && { excerpt }),
    ...(usageUnknown === true && { usageUnknown: true }),
  }
}

function correctionAnswer(value: unknown): CorrectionAnswer {
  const sent = value as Record<string, unknown> | null
  const state = states.find((one) => one === sent?.state)

  if (!state) throw unexpected()
  const service = RESEARCH_SERVICES.find((one) => one === sent?.service)
  const url = sent?.url

  if (
    url !== undefined &&
    (typeof url !== 'string' || !URL.canParse(url) || !/^https?:$/u.test(new URL(url).protocol))
  )
    throw unexpected()

  return { state, service, url, first: evidenceOf(sent?.first), second: evidenceOf(sent?.second) }
}

export async function reviewCorrection(request: CorrectionRequest) {
  return correctionAnswer(await window.api.mexericaResearch({ kind: 'correction', request }))
}
