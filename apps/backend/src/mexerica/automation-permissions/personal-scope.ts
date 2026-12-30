// Personal-area read grants have fixed field contracts and never confer a write permission.
import { z } from 'zod'

export const READ_AREAS = ['notes', 'people', 'tasks'] as const

const key = z.string().min(1).max(128)
const scopeLabel = z.string().max(40)

export const personalReadScope = z
  .discriminatedUnion('area', [
    z.object({ area: z.literal('notes'), category: scopeLabel.nullable() }).strict(),
    z.object({ area: z.literal('tasks'), listId: key.nullable() }).strict(),
    z
      .object({
        area: z.literal('people'),
        personId: key.nullable(),
        name: z.boolean(),
        dateLabel: z.string().trim().min(1).max(80).nullable(),
      })
      .strict(),
  ])
  .refine((scope) => scope.area !== 'people' || scope.name || scope.dateLabel !== null)

export type ReadScope = z.infer<typeof personalReadScope>
export type ReadArea = ReadScope['area']
