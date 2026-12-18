// What Berga's Director tools accept in the owner's private chat. The permission check reads
// the same schemas, so a call it lets through without a card is exactly what the tool runs.
import { z } from 'zod'

import { lessonFields } from './director-lessons-policy'
import { directorChanges } from './director-policy'

export const DIRECTOR_SETTINGS_TOOL = 'berga_director_settings'
export const DIRECTOR_LESSONS_TOOL = 'berga_director_lessons'

const label = z.string().max(200).optional()

export const directorSettingsInput = z
  .object({ label, changes: directorChanges.omit({ locale: true }).optional() })
  .strict()

export const directorLessonsInput = z
  .object({
    label,
    action: z.enum(['list', 'teach', 'edit', 'remove']),
    id: z.string().uuid().optional(),
    lesson: lessonFields.optional(),
  })
  .strict()
  .refine(({ action, id, lesson }) =>
    action === 'list'
      ? !id && !lesson
      : action === 'teach'
        ? !id && Boolean(lesson)
        : action === 'edit'
          ? Boolean(id && lesson)
          : Boolean(id) && !lesson,
  )

/** Removing a lesson still asks the owner on the card; every other call is the owner's own. */
export function cardFreeDirectorCall(tool: string, rawInput: unknown): boolean {
  if (tool === DIRECTOR_SETTINGS_TOOL) return directorSettingsInput.safeParse(rawInput).success
  if (tool !== DIRECTOR_LESSONS_TOOL) return false
  const parsed = directorLessonsInput.safeParse(rawInput)

  return parsed.success && parsed.data.action !== 'remove'
}
