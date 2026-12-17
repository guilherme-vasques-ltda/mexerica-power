// What each personal-area tool accepts and how it is described to the model (MEP-983).
import { z } from 'zod'

import type { PersonalArea } from './gate'

export const PERSONAL_AREA_TOOLS = {
  personal_tasks_list: 'tasks',
  personal_task_create: 'tasks',
  personal_people_find: 'people',
  personal_person_create: 'people',
  personal_notes_find: 'notes',
  personal_note_create: 'notes',
} as const satisfies Record<string, PersonalArea>

export type PersonalAreaTool = keyof typeof PERSONAL_AREA_TOOLS

const label = z.string().max(200).optional()
const query = z.string().trim().min(1).max(200).optional()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u)

export const inputs = {
  personal_tasks_list: z.object({ label, query }).strict(),
  personal_task_create: z
    .object({
      label,
      title: z.string().trim().min(1).max(300),
      notes: z.string().max(2_000).optional(),
      date: day.optional(),
      time: z
        .string()
        .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u)
        .optional(),
      timeZone: z.string().min(1).max(64).optional(),
    })
    .strict()
    .refine((v) => (v.time === undefined || (v.date && v.timeZone)) as boolean, {
      message: 'A time needs a date and a time zone.',
    }),
  personal_people_find: z.object({ label, query }).strict(),
  personal_person_create: z
    .object({
      label,
      name: z.string().trim().min(1).max(120),
      relation: z.string().trim().max(60).optional(),
      notes: z.string().max(4_000).optional(),
    })
    .strict(),
  personal_notes_find: z.object({ label, query }).strict(),
  personal_note_create: z
    .object({
      label,
      title: z.string().trim().max(200).optional(),
      body: z.string().min(1).max(20_000),
      category: z.string().trim().max(40).optional(),
    })
    .strict(),
} satisfies Record<PersonalAreaTool, z.ZodType>

export const DESCRIPTIONS: Record<PersonalAreaTool, string> = {
  personal_tasks_list:
    "List the person's open tasks and appointments in My tasks (title, date, list), optionally filtered by words in the title.",
  personal_task_create:
    "Create a task or reminder in My tasks, in the Inbox list, right away. Use date (YYYY-MM-DD) for a day; add time (HH:MM) only with the person's IANA timeZone.",
  personal_people_find: "Find people in the person's People area by name, relation or notes.",
  personal_person_create: "Add a contact to the person's People area right away.",
  personal_notes_find: "Find the person's notes by words in the title, text or category.",
  personal_note_create: "Save a note in the person's Notes area right away.",
}
