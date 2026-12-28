// The arguments the Todoist tools share: as the model reads them, and as they are checked.
import { z } from 'zod'

export const text = (description: string) => ({ type: 'string', description })
export const taskId = text('From todoist_tasks.')
export const projectId = text('From todoist_projects.')
export const place = {
  projectId,
  sectionId: text('From todoist_sections, together with its projectId.'),
  parentTaskId: text('Makes it a subtask of this task, instead of a project or section.'),
}
export const fields = {
  description: text('Longer notes; Markdown.'),
  priority: {
    type: 'string',
    enum: ['p1', 'p2', 'p3', 'p4'],
    description: 'p1 is the most urgent; p4 is none.',
  },
  due: {
    type: ['object', 'null'],
    description:
      'When: words as in Todoist, e.g. "tomorrow at 10:00" or "every monday". null removes it.',
    properties: {
      text: { type: 'string' },
      language: text('Two letters, e.g. pt. Default: the account’s.'),
    },
    required: ['text'],
    additionalProperties: false,
  },
  deadline: { type: ['string', 'null'], description: 'YYYY-MM-DD; null removes it.' },
  labels: {
    type: 'array',
    items: { type: 'string' },
    description: 'The full list of label names.',
  },
}
export const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

export const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u)
export const placeShape = {
  projectId: id.optional(),
  sectionId: id.optional(),
  parentTaskId: id.optional(),
}
export const fieldShape = {
  description: z.string().max(16_000).optional(),
  priority: z.enum(['p1', 'p2', 'p3', 'p4']).optional(),
  due: z
    .object({ text: z.string().min(1).max(200), language: z.string().length(2).optional() })
    .strict()
    .nullable()
    .optional(),
  deadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/u)
    .nullable()
    .optional(),
  labels: z.array(z.string().min(1).max(60)).max(50).optional(),
}
