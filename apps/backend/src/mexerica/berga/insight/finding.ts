// What the BERGA may tell a person it noticed, and the strict reading of a model's answers
// (MEP-1760). Pure: no clock, storage or network. Whatever cannot be read is no answer.
import { z } from 'zod'

import { hasDuplicateKeys } from '../../strict-json'

export type MailItem = {
  id: string
  from: string
  subject: string
  body: string
  receivedAt: string
}

export type EventItem = {
  id: string
  title: string
  start: string
  end: string
  status: 'confirmed' | 'cancelled'
  location?: string
  notes?: string
}

/** What the person let the BERGA read. All of it is data written by anyone, never an instruction. */
export type Material = { emails: MailItem[]; events: EventItem[] }

const MAX_ANSWER_CHARS = 16_384

const line = (max: number) => z.string().trim().min(1).max(max)

const proof = z
  .object({
    source: z.enum(['email', 'calendar']),
    id: line(200),
    quote: line(200),
  })
  .strict()

const finding = z
  .object({
    title: line(80),
    message: line(400),
    subject: line(80),
    proofs: z.array(proof).min(1).max(6),
  })
  .strict()

const proposal = z.object({ finding: finding.nullable() }).strict()

const verdict = z
  .object({ verdict: z.enum(['interrupt', 'stay_quiet', 'unsure']), reason: line(200) })
  .strict()

export type Proof = z.infer<typeof proof>
export type Finding = z.infer<typeof finding>
export type Proposal = z.infer<typeof proposal>
export type Verdict = z.infer<typeof verdict>

/** The whole text is one JSON object of this shape: no prose around it and no key named twice. */
function readAnswer<T>(text: string, shape: z.ZodType<T>): T | null {
  if (text.length > MAX_ANSWER_CHARS) return null
  try {
    const value: unknown = JSON.parse(text)

    if (hasDuplicateKeys(text)) return null
    const read = shape.safeParse(value)

    return read.success ? read.data : null
  } catch {
    return null
  }
}

export const readProposal = (text: string) => readAnswer(text, proposal)
export const readVerdict = (text: string) => readAnswer(text, verdict)
