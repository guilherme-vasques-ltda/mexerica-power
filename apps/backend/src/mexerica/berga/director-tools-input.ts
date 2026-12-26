// What Berga's Director tools accept in the owner's private chat. The permission check reads
// the same schemas, so a call it lets through without a card is exactly what the tool runs.
import { z } from 'zod'

import { lessonDraftSchema, lessonFields } from './director-lessons-policy'
import { directorChanges } from './director-policy'

export const DIRECTOR_SETTINGS_TOOL = 'berga_director_settings'
export const DIRECTOR_LESSONS_TOOL = 'berga_director_lessons'

const label = z.string().max(200).optional()

export const directorSettingsInput = z
  .object({
    label,
    changes: directorChanges
      .omit({ locale: true, decisionModel: true, decisionConnection: true })
      .refine((change) => !change.models?.some((model) => model.engine === 'mexerica-engine'))
      .optional(),
  })
  .strict()

export const directorLessonsInput = z
  .object({
    label,
    action: z.enum(['list', 'teach', 'edit']),
    id: z.guid().optional(),
    lesson: lessonFields.optional(),
  })
  .strict()
  .refine(({ action, id, lesson }) => {
    if (action === 'list') return !id && !lesson
    if (action === 'teach') return !id && lessonDraftSchema.safeParse(lesson).success

    return Boolean(id && lesson && Object.keys(lesson).length > 0)
  })

/** A call the tool itself accepts is the owner's own. Removing a lesson is not one: only the window removes. */
export function cardFreeDirectorCall(tool: string, rawInput: unknown): boolean {
  if (tool === DIRECTOR_SETTINGS_TOOL) return directorSettingsInput.safeParse(rawInput).success

  return tool === DIRECTOR_LESSONS_TOOL && directorLessonsInput.safeParse(rawInput).success
}
