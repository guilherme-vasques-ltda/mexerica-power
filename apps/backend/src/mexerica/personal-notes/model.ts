import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { MAX_SUMMARY_TRANSCRIPT } from '../../../../../packages/personal-areas/src/meeting-summary.ts'

export const RECEIPT_WINDOW_MS = 86_400_000
export const MAX_NOTES = 1_000
export const MAX_BODY = 100_000
export const PREVIEW_LENGTH = 240
export const MAX_RESULTS = 50

const id = z.string().uuid()

export const noteId = id
export const NOTE_COLORS = [
  '',
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'brown',
  'gray',
] as const
/** Color, pin and archive are optional, so an app that does not know them still writes notes. */
export const fields = z
  .object({
    title: z.string().trim().max(200),
    body: z.string().max(MAX_BODY),
    category: z.string().trim().max(40),
    color: z.enum(NOTE_COLORS).optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .strict()
  .refine(({ title, body }) => title.length > 0 || body.trim().length > 0, {
    message: 'Empty note',
  })

const base = {
  id,
  opId: z.string().regex(/^\d{13}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
}
const update = { ...base, baseRev: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }

export const operation = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('note.create'), fields }).strict(),
  z.object({ ...update, kind: z.literal('note.edit'), fields }).strict(),
  z.object({ ...update, kind: z.literal('note.delete') }).strict(),
])
export const meetingWords = z
  .object({
    transcript: z.string().trim().min(1).max(MAX_SUMMARY_TRANSCRIPT),
    locale: z.string().regex(/^[\w-]{2,35}$/u),
  })
  .strict()
export const search = z.object({ query: z.string().trim().min(1).max(200) }).strict()

export type Operation = z.infer<typeof operation>
export type Fields = z.infer<typeof fields>
export type Note = Required<Fields> & {
  id: string
  rev: number
  createdAt: string
  updatedAt: string
}
export type Summary = Omit<Note, 'body'> & { preview: string }
export type Result = { id: string; rev: number | null }

export function notFound(): never {
  throw new AppError(404, 'not_found', 'Not found')
}

export function conflict(): never {
  throw new AppError(409, 'personal_notes_conflict', 'This note has changed. Compare and choose.')
}

export function gone(): never {
  throw new AppError(409, 'personal_notes_gone', 'This note no longer exists.')
}

export function duplicate(): never {
  throw new AppError(409, 'personal_notes_duplicate', 'This request ID has already been used.')
}

export function capacity(): never {
  throw new AppError(409, 'personal_notes_capacity', 'The notes pilot limit has been reached.')
}

export function expired(): never {
  throw new AppError(409, 'personal_notes_expired', 'This request expired. Reload and try again.')
}

/** Matches the query as typed: every character is literal, letter case aside. */
export function literalPattern(query: string) {
  return new RegExp(query.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'), 'iu')
}
