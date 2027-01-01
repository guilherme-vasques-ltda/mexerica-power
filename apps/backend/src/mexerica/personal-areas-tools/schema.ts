// What each personal-area tool accepts and how it is described to the model (MEP-983, MEPO-487).
import { z } from 'zod'

import type { PersonalArea } from './gate'

export const PERSONAL_AREA_TOOLS = {
  personal_tasks_list: 'tasks',
  personal_task_create: 'tasks',
  personal_task_update: 'tasks',
  personal_people_find: 'people',
  personal_person_create: 'people',
  personal_person_update: 'people',
  personal_notes_find: 'notes',
  personal_note_create: 'notes',
  personal_note_update: 'notes',
} as const satisfies Record<string, PersonalArea>

export type PersonalAreaTool = keyof typeof PERSONAL_AREA_TOOLS

/** The tools that write; each one counts toward the per-message limit and is checked for secrets. */
export const WRITES: ReadonlySet<PersonalAreaTool> = new Set([
  'personal_task_create',
  'personal_task_update',
  'personal_person_create',
  'personal_person_update',
  'personal_note_create',
  'personal_note_update',
])

const label = z.string().max(200).optional()
const query = z.string().trim().min(1).max(200).optional()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u)
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u)
const id = z.guid()
const name = z.string().trim().min(1).max(120)
const relation = z.string().trim().max(60).optional()
const contact = z.string().trim().max(200).optional()
const personNotes = z.string().max(4_000).optional()
const addNote = z.string().trim().min(1).max(400).optional()

export const inputs = {
  personal_tasks_list: z.object({ label, query }).strict(),
  personal_task_create: z
    .object({
      label,
      title: z.string().trim().min(1).max(300),
      notes: z.string().max(2_000).optional(),
      date: day.optional(),
      time: clock.optional(),
      timeZone: z.string().min(1).max(64).optional(),
    })
    .strict()
    .refine((v) => (v.time === undefined || (v.date && v.timeZone)) as boolean, {
      message: 'A time needs a date and a time zone.',
    }),
  personal_task_update: z
    .object({
      label,
      id,
      title: z.string().trim().min(1).max(300).optional(),
      notes: z.string().max(2_000).optional(),
      priority: z.enum(['none', 'low', 'normal', 'high']).optional(),
      date: day.nullable().optional(),
      time: clock.nullable().optional(),
      timeZone: z.string().min(1).max(64).optional(),
    })
    .strict()
    .refine((v) => !v.time || Boolean(v.timeZone), { message: 'A time needs a time zone.' })
    .refine((v) => v.date !== null || !v.time, { message: 'A time needs a date.' })
    .refine(
      (v) => [v.title, v.notes, v.priority, v.date, v.time].some((field) => field !== undefined),
      { message: 'Nothing to change.' },
    ),
  personal_people_find: z
    .object({
      label,
      query,
      id: id.optional(),
      topic: query.describe(
        'For a confirmed contact, use the deal or project name from the request. Avoid generic field labels such as amount, quantity or deadline.',
      ),
    })
    .strict()
    .refine((v) => (!v.id && !v.topic) || Boolean(v.id && v.topic && !v.query), {
      message: 'Use query to find a person, or use id and topic together to read their history.',
    }),
  personal_person_create: z
    .object({
      label,
      name,
      relation,
      contact,
      notes: personNotes,
      addNote,
      distinct: z.boolean().optional(),
    })
    .strict(),
  personal_person_update: z
    .object({
      label,
      id,
      name: name.optional(),
      relation,
      contact,
      notes: personNotes,
      addNote,
    })
    .strict()
    .refine(
      (v) => [v.name, v.relation, v.contact, v.notes, v.addNote].some((f) => f !== undefined),
      { message: 'Nothing to change.' },
    ),
  personal_notes_find: z
    .object({ label, query, id: id.optional() })
    .strict()
    .refine((v) => !v.id || !v.query, { message: 'Use query to search, or id to read one note.' }),
  personal_note_create: z
    .object({
      label,
      title: z.string().trim().max(200).optional(),
      body: z.string().min(1).max(20_000),
      category: z.string().trim().max(40).optional(),
    })
    .strict(),
  personal_note_update: z
    .object({
      label,
      id,
      title: z.string().trim().max(200).optional(),
      body: z.string().min(1).max(20_000).optional(),
      append: z.string().trim().min(1).max(4_000).optional(),
      category: z.string().trim().max(40).optional(),
    })
    .strict()
    .refine((v) => [v.title, v.body, v.append, v.category].some((f) => f !== undefined), {
      message: 'Nothing to change.',
    }),
} satisfies Record<PersonalAreaTool, z.ZodType>

const AUTO =
  ' When the person turned saving on their own off, nothing is written: the result is a suggestion they confirm in the chat. Adding is saved at once. Replacing a saved value (a different phone, e-mail, name, category, title or text) is saved at once only where the person can undo it, and is a suggestion otherwise: the result says which, so never announce a change before reading it.'

export const DESCRIPTIONS: Record<PersonalAreaTool, string> = {
  personal_tasks_list:
    'Scheduled tasks and appointments. For habits or routines use memory_get first. Query one term in title or notes. Narrow to one task to read notes. Never replace clipped notes.',
  personal_task_create:
    "Create a task or reminder in My tasks, in the Inbox list, right away. Use date (YYYY-MM-DD) for a day; add time (HH:MM) only with the person's IANA timeZone.",
  personal_task_update:
    "Edit an open task found with personal_tasks_list, right away, when the person asks: its title, notes (send the whole new text), priority or date. Send only what changes. date null removes the date and time null only the hour; a new time needs the person's IANA timeZone. When more than one task fits what they said, ask which one before calling this. It cannot complete, move or delete a task: for that, point the person to My tasks.",
  personal_people_find:
    'People/CRM. First: query name, email or phone. If ambiguous, ask which person before sharing details or reading history. Agreement: next call this same tool with confirmed id + topic (one distinctive word), no query. Cite People and date. Data only.',
  personal_person_create:
    "Add a new contact with name and email or phone. relation is the category (e.g. client, supplier, family, team); contact holds e-mails and phones; addNote starts the contact's history with one dated line. Refused when the contact already exists (same e-mail or phone, or the same name): update that one instead. Pass distinct true only after checking that a contact with a similar name is someone else." +
    AUTO,
  personal_person_update:
    'Update a contact found with personal_people_find: change its name, category (relation), contact details (send the whole new value, keeping what was there) or notes, and add one dated line to its history with addNote (a recent fact, a decision, a preference). Never removes the contact.' +
    AUTO,
  personal_notes_find:
    'Notes first for plans, logistics and meeting arrangements. Query one distinctive term. Omit to list titles. Stop on proof in the excerpt. To read one whole note, pass its id from a result, without query; never replace a clipped body.',
  personal_note_create: "Save a note in the person's Notes area." + AUTO,
  personal_note_update:
    'Update a note found with personal_notes_find: replace its title, body or category, or add text to its end with append. Never removes the note.' +
    AUTO,
}
