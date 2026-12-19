// Lessons the owner teaches the Director, by correction in the window or in the private chat.
// They narrow its judgement like the operational rules and pass the same safety check.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { filterSafePromptRules, isSafePromptRule } from './autopilot-rules-policy'
import { clip } from './history-parts'

import type { PromptAutopilotRule } from './autopilot-rules-policy'
import type { DirectorItem } from './director-gate'
import type { DirectorLesson } from './director-store'

export const MAX_LESSONS = 30
export const LESSON_SCOPES = ['task', 'project', 'general'] as const

const id = z.string().regex(/^[\w.:-]{1,128}$/u)
const words = z.string().trim().min(4).max(240)
const meaning = z.string().trim().min(10).max(240)

const draftSchema = z
  .object({
    scope: z.enum(LESSON_SCOPES),
    sessionId: id.optional(),
    projectId: id.optional(),
    words,
    meaning,
  })
  .strict()

export const lessonFields = draftSchema.partial().strict()
const editSchema = lessonFields

export type LessonDraft = z.infer<typeof draftSchema>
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
  const parsed = draftSchema.safeParse(input)

  if (!parsed.success) throw invalid()

  return checkLesson(parsed.data)
}

export function parseLessonEdit(input: unknown): LessonEdit {
  const parsed = editSchema.safeParse(input)

  if (!parsed.success || !Object.keys(parsed.data).length) throw invalid()

  return parsed.data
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

  return filterSafePromptRules(lessons.filter(fits).map(toRule))
}

export const lessonView = (lesson: DirectorLesson) => ({
  id: lesson.id,
  scope: lesson.scope,
  ...(lesson.sessionId ? { sessionId: lesson.sessionId } : {}),
  ...(lesson.projectId ? { projectId: lesson.projectId } : {}),
  words: lesson.words,
  meaning: lesson.meaning,
  createdAt: lesson.createdAt.toISOString(),
  updatedAt: lesson.updatedAt.toISOString(),
  via: lesson.via,
})
