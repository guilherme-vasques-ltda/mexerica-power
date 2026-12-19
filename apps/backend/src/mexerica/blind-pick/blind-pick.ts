import { randomInt, randomUUID } from 'node:crypto'

import { z } from 'zod'

import { AppError } from '@/lib/errors'

export const BLIND_PICK_CRITERIA = [
  'complete',
  'format',
  'grounded',
  'numbers',
  'ready',
  'clean',
] as const

export type BlindPickCriterion = (typeof BLIND_PICK_CRITERIA)[number]
export type BlindPickOptionId = 'A' | 'B'
export type BlindPickChoice = BlindPickOptionId | 'neither'
export type BlindPickStatus = 'open' | 'picked' | 'discarded'
export type BlindPickChecks = Record<BlindPickCriterion, boolean>
export const BLIND_PICK_MAX_CANDIDATE_TEXT = 20_000
export const BLIND_PICK_MAX_PROMPT = 2_000
export const BLIND_PICK_MAX_NOTE = 500
export const BLIND_PICK_MAX_LABEL = 160

const SESSION_ID = z.string().regex(/^[\w:-][\w.:-]{0,127}$/u)
const candidateSchema = z.strictObject({
  sessionId: SESSION_ID,
  text: z.string().trim().min(1).max(BLIND_PICK_MAX_CANDIDATE_TEXT),
  label: z.string().trim().max(BLIND_PICK_MAX_LABEL).optional(),
})

export const blindPickChecksSchema = z.strictObject({
  complete: z.boolean(),
  format: z.boolean(),
  grounded: z.boolean(),
  numbers: z.boolean(),
  ready: z.boolean(),
  clean: z.boolean(),
})

export const createBlindPickSchema = z.strictObject({
  sourceSessionId: SESSION_ID,
  promptSummary: z.string().trim().max(BLIND_PICK_MAX_PROMPT).optional(),
  candidates: z.tuple([candidateSchema, candidateSchema]),
})

export const pickBlindOptionSchema = z.strictObject({
  choice: z.enum(['A', 'B', 'neither']),
  checks: blindPickChecksSchema,
  note: z.string().trim().max(BLIND_PICK_MAX_NOTE).optional(),
})

export type BlindPickActor = { teamId: string; userId: string }
export type BlindPickCandidateInput = { sessionId: string; text: string; label?: string }
export type CreateBlindPickInput = {
  sourceSessionId: string
  promptSummary?: string
  candidates: [BlindPickCandidateInput, BlindPickCandidateInput]
}
export type PickBlindOptionInput = {
  choice: BlindPickChoice
  checks: BlindPickChecks
  note?: string
}
export type BlindPickOptionRecord = {
  optionId: BlindPickOptionId
  sessionId: string
  text: string
  label: string
}
export type BlindPickDoc = {
  _id: string
  teamId: string
  userId: string
  sourceSessionId: string
  status: BlindPickStatus
  revision: number
  promptSummary?: string
  options: [BlindPickOptionRecord, BlindPickOptionRecord]
  choice?: BlindPickChoice
  checks?: BlindPickChecks
  note?: string
  revealedAt?: Date
  createdAt: Date
  updatedAt: Date
}
export type BlindPickOpenOptionView = { optionId: BlindPickOptionId; text: string }
export type BlindPickRevealedOptionView = BlindPickOpenOptionView & {
  sessionId: string
  label: string
}
type BlindPickBaseView = {
  id: string
  sourceSessionId: string
  revision: number
  promptSummary?: string
  criteria: BlindPickCriterion[]
  antiLengthBias: true
  createdAt: string
}
export type BlindPickOpenView = BlindPickBaseView & {
  status: 'open'
  options: [BlindPickOpenOptionView, BlindPickOpenOptionView]
}
export type BlindPickRevealedView = BlindPickBaseView & {
  status: 'picked' | 'discarded'
  choice: BlindPickChoice
  checks: BlindPickChecks
  note?: string
  revealedAt: string
  winnerSessionId?: string
  options: [BlindPickRevealedOptionView, BlindPickRevealedOptionView]
}
export type BlindPickView = BlindPickOpenView | BlindPickRevealedView

function boundText(value: string, max: number, code: string, message: string): string {
  const trimmed = value.trim()

  if (!trimmed || trimmed.length > max) throw new AppError(400, code, message)

  return trimmed
}

function boundOptional(value: string | undefined, max: number, code: string): string | undefined {
  if (value === undefined) return undefined
  const trimmed = value.trim()

  if (!trimmed) return undefined
  if (trimmed.length > max) throw new AppError(400, code, 'Text exceeds maximum allowed length.')

  return trimmed
}

function normalizeCandidate(candidate: BlindPickCandidateInput) {
  const sessionId = candidate.sessionId.trim()

  if (!sessionId) throw new AppError(400, 'invalid_candidate', 'Candidate session is required.')
  const text = boundText(
    candidate.text,
    BLIND_PICK_MAX_CANDIDATE_TEXT,
    'invalid_candidate_text',
    'Candidate output must be non-empty and within the character limit.',
  )
  const trimmedLabel = candidate.label?.trim().slice(0, BLIND_PICK_MAX_LABEL) ?? ''
  const label = trimmedLabel.length > 0 ? trimmedLabel : sessionId

  return { sessionId, text, label }
}

/** Randomly maps two candidates to opaque option IDs A and B in fixed [A, B] order. */
export function assignBlindIds(
  candidates: [BlindPickCandidateInput, BlindPickCandidateInput],
  bit?: 0 | 1,
): [BlindPickOptionRecord, BlindPickOptionRecord] {
  const first = normalizeCandidate(candidates[0])
  const second = normalizeCandidate(candidates[1])
  const flip = bit ?? (randomInt(0, 2) as 0 | 1)
  const optionA = flip === 0 ? first : second
  const optionB = flip === 0 ? second : first

  return [
    { optionId: 'A', ...optionA },
    { optionId: 'B', ...optionB },
  ]
}

export function createBlindPick(
  actor: BlindPickActor,
  input: CreateBlindPickInput,
  now = new Date(),
  bit?: 0 | 1,
): BlindPickDoc {
  const firstId = input.candidates[0].sessionId.trim()
  const secondId = input.candidates[1].sessionId.trim()

  if (firstId === secondId) {
    throw new AppError(
      400,
      'identical_candidates',
      'Choose two different attempts to compare blindly.',
    )
  }
  const promptSummary = boundOptional(
    input.promptSummary,
    BLIND_PICK_MAX_PROMPT,
    'invalid_prompt_summary',
  )
  const options = assignBlindIds(input.candidates, bit)

  return {
    _id: randomUUID(),
    teamId: actor.teamId,
    userId: actor.userId,
    sourceSessionId: input.sourceSessionId.trim(),
    status: 'open',
    revision: 1,
    ...(promptSummary ? { promptSummary } : {}),
    options,
    createdAt: now,
    updatedAt: now,
  }
}

function validateChecks(checks: BlindPickChecks): BlindPickChecks {
  const out = {} as BlindPickChecks

  for (const key of BLIND_PICK_CRITERIA) {
    if (typeof checks[key] !== 'boolean') {
      throw new AppError(400, 'incomplete_checklist', 'Complete all 6 checklist items first.')
    }
    out[key] = checks[key]
  }

  return out
}

const VALID_CHOICES = new Set<string>(['A', 'B', 'neither'])

export function pickBlindOption(
  doc: BlindPickDoc,
  input: PickBlindOptionInput,
  now = new Date(),
): BlindPickDoc {
  if (doc.status !== 'open') {
    throw new AppError(409, 'blind_pick_closed', 'This blind comparison has already been decided.')
  }
  if (!VALID_CHOICES.has(input.choice)) {
    throw new AppError(400, 'invalid_choice', 'Choice must be A, B, or neither.')
  }
  const checks = validateChecks(input.checks)
  const note = boundOptional(input.note, BLIND_PICK_MAX_NOTE, 'invalid_note')
  const status: BlindPickStatus = input.choice === 'neither' ? 'discarded' : 'picked'

  return {
    ...doc,
    status,
    choice: input.choice,
    checks,
    ...(note ? { note } : {}),
    revealedAt: now,
    updatedAt: now,
    revision: doc.revision + 1,
  }
}

const EMPTY_CHECKS: BlindPickChecks = {
  complete: false,
  format: false,
  grounded: false,
  numbers: false,
  ready: false,
  clean: false,
}

/** Never exposes sessionId, label, or original order while status is open. */
export function blindPickView(doc: BlindPickDoc): BlindPickView {
  const [a, b] = doc.options
  const base: BlindPickBaseView = {
    id: doc._id,
    sourceSessionId: doc.sourceSessionId,
    revision: doc.revision,
    ...(doc.promptSummary ? { promptSummary: doc.promptSummary } : {}),
    criteria: [...BLIND_PICK_CRITERIA],
    antiLengthBias: true,
    createdAt: doc.createdAt.toISOString(),
  }

  if (doc.status === 'open') {
    return {
      ...base,
      status: 'open',
      options: [
        { optionId: a.optionId, text: a.text },
        { optionId: b.optionId, text: b.text },
      ],
    }
  }
  const winner =
    doc.choice === 'A' || doc.choice === 'B'
      ? doc.options.find((opt) => opt.optionId === doc.choice)
      : undefined

  return {
    ...base,
    status: doc.status,
    choice: doc.choice ?? 'neither',
    checks: doc.checks ?? EMPTY_CHECKS,
    ...(doc.note ? { note: doc.note } : {}),
    revealedAt: (doc.revealedAt ?? doc.updatedAt).toISOString(),
    ...(winner ? { winnerSessionId: winner.sessionId } : {}),
    options: [
      { optionId: a.optionId, text: a.text, sessionId: a.sessionId, label: a.label },
      { optionId: b.optionId, text: b.text, sessionId: b.sessionId, label: b.label },
    ],
  }
}
