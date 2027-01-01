// What the issue routes accept.
import { z } from 'zod'

const id = z.guid()
/** Sent to Linear as the new item's id, which must be a UUID v4. */
const clientId = z.uuidv4()
const cursor = z.string().min(1).max(512)
const revision = z.number().int().positive()

export const linkBody = z
  .object({
    accountId: z.string().min(1).max(64),
    scope: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('team'), id }).strict(),
      z.object({ kind: z.literal('project'), id }).strict(),
      z.object({ kind: z.literal('all') }).strict(),
    ]),
    expectedRevision: revision.optional(),
  })
  .strict()

export const splitBody = z
  .object({
    botId: z.string().min(1).max(128).optional(),
    locale: z
      .string()
      .regex(/^[a-zA-Z0-9-]{1,35}$/u)
      .optional(),
  })
  .strict()

export const syncBody = z
  .object({
    sync: z.object({ enabled: z.boolean(), createIssue: z.boolean() }).strict(),
    expectedRevision: revision,
  })
  .strict()

export const optionsQuery = z
  .object({
    accountId: z.string().min(1).max(64).optional(),
    teamsAfter: cursor.optional(),
    projectsAfter: cursor.optional(),
  })
  .strict()

/** Comma separated values. */
const list = <T extends z.ZodType>(item: T) =>
  z
    .string()
    .max(4000)
    .transform((value) => value.split(','))
    .pipe(z.array(item).min(1).max(50) as z.ZodType<z.output<T>[], string[]>)
    .optional()

const idOrNone = z.union([id, z.literal('none')])

export const listQuery = z
  .object({
    state: list(id),
    stateType: list(
      z.enum(['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled', 'duplicate']),
    ),
    assignee: list(idOrNone),
    label: list(id),
    priority: list(z.coerce.number().int().min(0).max(4)),
    cycle: list(idOrNone),
    project: list(idOrNone),
    q: z.string().trim().min(1).max(200).optional(),
    after: cursor.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(50),
  })
  .strict()

export const metaQuery = z.object({ after: cursor.optional() }).strict()
export const detailQuery = z
  .object({ commentsAfter: cursor.optional(), historyAfter: cursor.optional() })
  .strict()

const title = z.string().trim().min(1).max(500)
const description = z.string().max(50_000)
const priority = z.number().int().min(0).max(4)
const labelIds = z.array(id).max(50)
const dueDate = z.iso.date()
const estimate = z.number().int().min(0).max(100)

export const createBody = z
  .object({
    id: clientId,
    teamId: id.optional(),
    title,
    description: description.optional(),
    stateId: id.optional(),
    assigneeId: id.optional(),
    priority: priority.optional(),
    labelIds: labelIds.optional(),
    cycleId: id.optional(),
    projectId: id.optional(),
    dueDate: dueDate.optional(),
    estimate: estimate.optional(),
    parentId: id.optional(),
  })
  .strict()

export const patchBody = z
  .object({
    title: title.optional(),
    description: description.optional(),
    stateId: id.optional(),
    assigneeId: id.nullable().optional(),
    priority: priority.optional(),
    labelIds: labelIds.optional(),
    cycleId: id.nullable().optional(),
    projectId: id.nullable().optional(),
    dueDate: dueDate.nullable().optional(),
    estimate: estimate.nullable().optional(),
    parentId: id.nullable().optional(),
    subIssueSortOrder: z.number().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to change')

const text = z.string().trim().min(1).max(20_000)

export const childrenQuery = z
  .object({ after: cursor.optional(), limit: z.coerce.number().int().min(1).max(50).default(50) })
  .strict()

export const commentBody = z.object({ id: clientId, body: text, parentId: id.optional() }).strict()
export const commentEdit = z.object({ body: text }).strict()
/** An emoji by its Linear name, such as +1 or thumbsup, or the character itself. */
export const reactionBody = z.object({ id: clientId, emoji: z.string().min(1).max(64) }).strict()

export type LinkInput = z.infer<typeof linkBody>
export type CreateInput = z.infer<typeof createBody>
export type PatchInput = z.infer<typeof patchBody>
export type CommentInput = z.infer<typeof commentBody>
export type ReactionInput = z.infer<typeof reactionBody>
