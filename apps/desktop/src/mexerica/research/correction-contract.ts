import { z } from 'zod'

import { RESEARCH_SERVICES } from './contract'

import type { ResearchService } from './contract'

export type CorrectionRequest = {
  teamId: string
  botId: string
  attempt: string
  document: { id: string; version: number; sequence: number }
  claim: string
  sourceUrl: string
  service: ResearchService
  correction?: string
}

const evidence = z.object({
  status: z.enum(['supported', 'contradiction', 'unproven']),
  excerpt: z.string().optional(),
  checkedAt: z.iso.datetime(),
  calls: z.union([z.literal(0), z.literal(1)]),
  usageUnknown: z.literal(true).optional(),
})
const answer = z.object({
  state: z.enum(['ready', 'reading', 'changed', 'unavailable', 'unchanged', 'interrupted']),
  service: z.enum(RESEARCH_SERVICES).optional(),
  url: z.url({ protocol: /^https?$/u }).optional(),
  first: evidence.optional(),
  second: evidence.optional(),
})

export type CorrectionEvidence = z.infer<typeof evidence>
export type CorrectionAnswer = z.infer<typeof answer>

export async function reviewCorrection(request: CorrectionRequest) {
  return answer.parse(await window.api.mexericaResearch({ kind: 'correction', request }))
}
