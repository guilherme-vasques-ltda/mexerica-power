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
