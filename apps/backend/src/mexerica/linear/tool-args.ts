import { z } from 'zod'

export const accountArg = z.object({ accountId: z.string().min(1).max(64).optional() }).strict()
export const pageArgs = {
  first: z.number().int().min(1).max(50).optional(),
  after: z.string().min(1).max(512).optional(),
}
export const issueRef = z.string().trim().min(1).max(2048)
export const accountsArgs = accountArg
export const searchArgs = accountArg
  .extend({
    text: z.string().trim().min(1).max(300).optional(),
    team: z.string().trim().min(1).max(100).optional(),
    project: z.string().trim().min(1).max(100).optional(),
    cycle: z.string().trim().min(1).max(100).optional(),
    assignee: z.string().trim().min(1).max(100).optional(),
    stateType: z
      .enum(['backlog', 'unstarted', 'started', 'completed', 'canceled', 'triage'])
      .optional(),
    label: z.string().trim().min(1).max(100).optional(),
    priority: z.number().int().min(0).max(4).optional(),
    updatedSince: z
      .string()
      .max(64)
      .refine((value) => Number.isFinite(Date.parse(value)))
      .optional(),
    orderBy: z
      .enum(['updated_desc', 'updated_asc', 'created_desc', 'created_asc', 'priority'])
      .optional(),
    ...pageArgs,
  })
  .strict()
export const issueArgs = accountArg.extend({ issue: issueRef }).strict()
export const commentsArgs = issueArgs.extend(pageArgs).strict()
export const myIssuesArgs = accountArg.extend(pageArgs).strict()
export const teamContextArgs = accountArg
  .extend({ team: z.string().trim().min(1).max(100) })
  .strict()
export const listProjectsArgs = accountArg.extend(pageArgs).strict()
export const getProjectArgs = accountArg
  .extend({ project: z.string().trim().min(1).max(100) })
  .strict()
export const listCyclesArgs = accountArg
  .extend({ team: z.string().trim().min(1).max(100).optional(), ...pageArgs })
  .strict()

const issue = z.string().trim().min(1).max(2048)
const team = z.string().trim().min(1).max(100)
const id = z.string().trim().min(1).max(100)
const text = z.string().trim().min(1).max(30_000)

export const createIssueArgs = accountArg
  .extend({
    team,
    title: z.string().trim().min(1).max(300),
    description: z.string().trim().max(30_000).optional(),
    assigneeId: id.optional(),
    priority: z.number().int().min(0).max(4).optional(),
    labelIds: z.array(id).max(20).optional(),
    projectId: id.optional(),
    cycleId: id.optional(),
    parentId: id.optional(),
    stateId: id.optional(),
    estimate: z.number().int().min(0).max(1000).optional(),
    dueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/u)
      .optional(),
  })
  .strict()
export const createLabelArgs = accountArg
  .extend({
    team,
    name: z.string().trim().min(1).max(100),
    color: z.string().trim().min(1).max(32).optional(),
    description: z.string().trim().max(1000).optional(),
  })
  .strict()
export const projectUpdateArgs = accountArg
  .extend({
    project: id,
    body: z.string().trim().max(30_000).optional(),
    health: z.enum(['onTrack', 'atRisk', 'offTrack']).optional(),
  })
  .strict()
export const commentArgs = accountArg
  .extend({ issue, body: text, parentId: id.optional() })
  .strict()
export const updateIssueArgs = accountArg
  .extend({
    issue,
    title: z.string().trim().min(1).max(300).optional(),
    description: text.optional(),
    assigneeId: id.optional(),
    priority: z.number().int().min(0).max(4).optional(),
    estimate: z.number().int().min(0).max(1000).optional(),
    dueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/u)
      .optional(),
    parentId: id.optional(),
  })
  .strict()
  .refine(
    (value) =>
      [
        value.title,
        value.description,
        value.assigneeId,
        value.priority,
        value.estimate,
        value.dueDate,
        value.parentId,
      ].some((field) => field !== undefined),
    { message: 'Provide at least one field to change.' },
  )
export const setStatusArgs = accountArg
  .extend({ issue, state: z.string().trim().min(1).max(100) })
  .strict()
export const setLabelsArgs = accountArg
  .extend({
    issue,
    add: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
    remove: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.add?.length || value.remove?.length), {
    message: 'Provide labels to add or remove.',
  })
export const setCycleProjectArgs = accountArg
  .extend({
    issue,
    cycleId: id.nullable().optional(),
    projectId: id.nullable().optional(),
  })
  .strict()
  .refine((value) => value.cycleId !== undefined || value.projectId !== undefined, {
    message: 'Provide cycleId or projectId to change.',
  })
export const linkPrArgs = accountArg
  .extend({
    issue,
    url: z.string().max(2048).url().startsWith('https://'),
    title: z.string().trim().max(300).optional(),
  })
  .strict()
export const relateIssuesArgs = accountArg
  .extend({
    issue,
    relatedIssue: issue,
    relation: z.enum(['blocks', 'blocked_by', 'related', 'duplicate']),
  })
  .strict()
export const linkConversationArgs = accountArg.extend({ issue }).strict()
