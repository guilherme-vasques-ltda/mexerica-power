import { BOT_CAPABILITIES_PATH } from './approval-default.ts'

const CODES = [
  'outside-orders',
  'no-confirmation',
  'ignore-refusal',
  'share-secrets',
  'ignore-rules',
  'too-long',
  'long',
  'reserved-title',
  'repeated-line',
] as const
const PROTECTIONS = ['content-is-data', 'one-yes-one-action', 'no-means-stop'] as const

export type ReviewCode = (typeof CODES)[number]
export type ReviewProtection = (typeof PROTECTIONS)[number]
export type ReviewFinding = {
  code: ReviewCode
  /** Where the passage is in the reviewed text, as `slice` takes it. */
  start: number
  end: number
  /** What to put in its place; empty removes it, and absent leaves it to the person. */
  replacement?: string
}
export type InstructionReview = {
  findings: ReviewFinding[]
  /** False when the check for risky phrases could not run on the text. */
  protectionReviewed: boolean
  protections: ReviewProtection[]
}
export type InstructionReviewRequest = { teamId: string; sessionId: string; instructions: string }

export type InstructionReviewWindowApi = {
  mexericaInstructionReviewOffered(): Promise<boolean>
  /** Null when this chat has no review: it is not the caller's own Bot. */
  mexericaReviewInstructions(request: InstructionReviewRequest): Promise<InstructionReview | null>
}

/** The longest text the server reviews; past it the screen says so instead of asking. */
export const INSTRUCTION_REVIEW_MAX = 16_000

export const instructionReviewPath = (sessionId: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/instructions/review`

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Only `instructionReview: 1` counts: an older server keeps the editor as it was. */
export async function readInstructionReviewOffer(read: (path: string) => Promise<unknown>) {
  const features = await read(BOT_CAPABILITIES_PATH).catch(() => null)

  return isObject(features) && features.instructionReview === 1
}

const position = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0

function parseFinding(value: unknown, length: number): ReviewFinding[] {
  if (!isObject(value)) return []
  const { start, end, replacement } = value
  const code = CODES.find((known) => known === value.code)

  if (!code || !position(start) || !position(end) || start >= end || end > length) return []

  return [{ code, start, end, ...(typeof replacement === 'string' ? { replacement } : {}) }]
}

/** Reads an answer about `text`, leaving out what this app does not know how to show. */
export function parseInstructionReview(value: unknown, text: string): InstructionReview | null {
  if (!isObject(value) || !Array.isArray(value.findings) || !Array.isArray(value.protections))
    return null
  const said: unknown[] = value.protections

  return {
    findings: value.findings.flatMap((finding) => parseFinding(finding, text.length)),
    protectionReviewed: value.protectionReviewed === true,
    protections: PROTECTIONS.filter((protection) => said.includes(protection)),
  }
}
