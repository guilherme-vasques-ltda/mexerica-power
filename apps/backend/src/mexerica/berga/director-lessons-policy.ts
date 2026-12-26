// Lessons the owner teaches the Director, by correction in the window or in the private chat.
// They narrow its judgement like the operational rules and pass the same safety check.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import {
  filterSafePromptRules,
  isSafePromptRule,
  MAX_DIRECTOR_LESSONS,
} from './autopilot-rules-policy'
import { clip } from './history-parts'

import type { PromptAutopilotRule } from './autopilot-rules-policy'
import type { DirectorItem } from './director-gate'
import type { DirectorLesson } from './director-store'

export const MAX_LESSONS = MAX_DIRECTOR_LESSONS
export const LESSON_SCOPES = ['task', 'project', 'general'] as const
export const LESSON_CONFIDENCES = ['high', 'medium', 'low'] as const
export const MAX_LESSON_EVIDENCE = 500
export type LessonConfidence = (typeof LESSON_CONFIDENCES)[number]

const id = z.string().regex(/^[\w.:-]{1,128}$/u)
const words = z.string().trim().min(4).max(240)
const meaning = z.string().trim().min(10).max(240)
const evidence = z
  .string()
  .trim()
  .min(1)
  .max(MAX_LESSON_EVIDENCE)
  .describe('Concrete excerpt, quote, or reference showing why the lesson exists.')
const confidence = z
  .enum(LESSON_CONFIDENCES)
  .describe('How certain the lesson is: high, medium, or low.')
const confounded = z
  .boolean()
  .describe('True when multiple changes overlapped so the cause is uncertain.')

export const lessonDraftSchema = z
  .object({
    scope: z.enum(LESSON_SCOPES),
    sessionId: id.optional(),
    projectId: id.optional(),
    words,
    meaning,
    evidence: evidence.optional(),
    confidence: confidence.optional(),
    confounded: confounded.optional(),
  })
  .strict()

const editSchema = lessonDraftSchema
  .partial()
  .extend({
    evidence: evidence.nullable().optional(),
    confidence: confidence.nullable().optional(),
    confounded: confounded.nullable().optional(),
  })
  .strict()

export const lessonFields = editSchema

export type LessonDraft = z.infer<typeof lessonDraftSchema>
export type LessonEdit = z.infer<typeof editSchema>

const invalid = () =>
  new AppError(400, 'invalid_berga_director_lesson', 'Invalid or unsafe Director lesson.')

export const toRule = (lesson: Pick<DirectorLesson, 'words' | 'meaning'>): PromptAutopilotRule => ({
  kind: 'boundary',
  title: clip(lesson.words, 80),
  instruction: lesson.meaning,
})

/** A lesson needs the target of its scope, and text the rules' safety check accepts. */
export function checkLesson<T extends Partial<LessonDraft>>(lesson: T): T {
  if (lesson.scope === 'task' && !lesson.sessionId) throw invalid()
  if (lesson.scope === 'project' && !lesson.projectId) throw invalid()
  if (
    lesson.words &&
    lesson.meaning &&
    !isSafePromptRule(toRule({ words: lesson.words, meaning: lesson.meaning }))
  )
    throw invalid()

  return lesson
}

export function parseLessonDraft(input: unknown): LessonDraft {
  const parsed = lessonDraftSchema.safeParse(input)

  if (!parsed.success) throw invalid()

  return checkLesson(parsed.data)
}

export function parseLessonEdit(input: unknown): LessonEdit {
  const parsed = editSchema.safeParse(input)

  if (!parsed.success || !Object.keys(parsed.data).length) throw invalid()

  return parsed.data
}

/** Merges a validated edit onto an existing lesson; `null` clears optional grounding fields. */
export function applyLessonEdit(
  before: DirectorLesson,
  edit: LessonEdit,
  now: Date,
): DirectorLesson {
  const nextEvidence = edit.evidence === undefined ? before.evidence : (edit.evidence ?? undefined)
  const nextConfidence =
    edit.confidence === undefined ? before.confidence : (edit.confidence ?? undefined)
  const nextConfounded =
    edit.confounded === undefined ? before.confounded : edit.confounded === true || undefined
  const {
    sessionId,
    projectId,
    evidence: _evidence,
    confidence: _confidence,
    confounded: _confounded,
    ...rest
  } = checkLesson({
    ...before,
    ...edit,
    evidence: nextEvidence,
    confidence: nextConfidence,
    confounded: nextConfounded,
    updatedAt: now,
  })

  return {
    ...rest,
    ...(rest.scope === 'task' && sessionId ? { sessionId } : {}),
    ...(rest.scope === 'project' && projectId ? { projectId } : {}),
    ...(nextEvidence ? { evidence: nextEvidence } : {}),
    ...(nextConfidence ? { confidence: nextConfidence } : {}),
    ...(nextConfounded ? { confounded: true } : {}),
  }
}

/** The lessons that apply to one task: general ones, its project's and its own. */
export function lessonRules(
  lessons: readonly DirectorLesson[],
  item: Pick<DirectorItem, 'sessionId' | 'projectId'>,
): PromptAutopilotRule[] {
  const fits = (lesson: DirectorLesson) =>
    lesson.scope === 'general' ||
    (lesson.scope === 'task' && lesson.sessionId === item.sessionId) ||
    (lesson.scope === 'project' && Boolean(item.projectId) && lesson.projectId === item.projectId)

  const rank = (lesson: DirectorLesson) => LESSON_SCOPES.indexOf(lesson.scope)
  const applicable = lessons
    .filter((lesson) => !lesson.preference && fits(lesson))
    .sort(
      (a, b) => rank(a) - rank(b) || (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0),
    )

  return filterSafePromptRules(applicable.map(toRule))
}

export const lessonView = (lesson: DirectorLesson) => ({
  id: lesson.id,
  scope: lesson.scope,
  ...(lesson.sessionId ? { sessionId: lesson.sessionId } : {}),
  ...(lesson.projectId ? { projectId: lesson.projectId } : {}),
  words: lesson.words,
  meaning: lesson.meaning,
  ...(lesson.evidence ? { evidence: lesson.evidence } : {}),
  ...(lesson.confidence ? { confidence: lesson.confidence } : {}),
  ...(lesson.confounded ? { confounded: true } : {}),
  createdAt: lesson.createdAt.toISOString(),
  updatedAt: lesson.updatedAt.toISOString(),
  via: lesson.via,
})
