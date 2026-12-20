import { z } from 'zod'

import { signedPayload, signClaims } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'

import type { Owner } from './connections'

const hexId = z.string().regex(/^[a-f0-9]{24}$/u)
const accountId = z.string().regex(/^(key|oauth):[a-f0-9]{24}$/u)
const uuid = z.string().uuid()

export const issueIdentifier = z
  .string()
  .max(100)
  .regex(/^[A-Za-z0-9]+-\d+$/u)
export const LINEAR_TASK_REQUEST_MAX = 3800
const draftTtl = 15 * 60

export const taskPreviewInput = z
  .object({ bindingId: hexId, accountId, identifier: issueIdentifier })
  .strict()

export const taskConfirmInput = z
  .object({
    draft: z.string().min(1).max(2048),
    accountId,
    projectId: uuid,
    botId: z.string().min(1).max(128),
    request: z.string().trim().min(1).max(LINEAR_TASK_REQUEST_MAX),
    moveIssue: z.boolean(),
    locale: z
      .string()
      .regex(/^[a-zA-Z0-9-]{1,35}$/u)
      .optional(),
  })
  .strict()

export type TaskPreviewInput = z.infer<typeof taskPreviewInput>
export type TaskConfirmInput = z.infer<typeof taskConfirmInput>

const draftScope = z.object({
  bindingId: hexId,
  accountId,
  orgId: uuid,
  viewerId: uuid,
  issueId: uuid,
  issueTeamId: uuid,
})

export type DraftScope = z.infer<typeof draftScope>

const draftClaims = draftScope.extend({
  aud: z.literal('mexerica-linear-task-draft'),
  teamId: hexId,
  userId: hexId,
  membership: z.number().int(),
  exp: z.number().int(),
})

export function signTaskDraft(owner: Owner, scope: DraftScope, now = Date.now()): string {
  return signClaims({
    ...scope,
    aud: 'mexerica-linear-task-draft',
    teamId: owner.teamId,
    userId: owner.userId,
    membership: owner.membership,
    exp: Math.floor(now / 1000) + draftTtl,
  })
}

export function readTaskDraft(owner: Owner, draft: string, now = Date.now()): DraftScope {
  const checked = draftClaims.safeParse(signedPayload(draft))

  if (
    !checked.success ||
    checked.data.exp <= Math.floor(now / 1000) ||
    checked.data.teamId !== owner.teamId ||
    checked.data.userId !== owner.userId ||
    checked.data.membership !== owner.membership
  )
    throw new AppError(409, 'linear_task_draft_expired', 'Open the Linear task draft again')

  return draftScope.parse(checked.data)
}

export type LinearTaskOption = { id: string; name: string }
export type LinearTaskPreview =
  | { kind: 'existing'; sessionId: string }
  | {
      kind: 'draft'
      draft: string
      identifier: string
      audience: 'only-you'
      moveIssue: true
      projects: LinearTaskOption[]
      bots: LinearTaskOption[]
    }

export type LinearMoveResult = 'off' | 'updated' | 'unchanged' | 'unavailable' | 'uncertain'
export type LinearTaskConfirmation =
  | { kind: 'existing'; sessionId: string }
  | { kind: 'started'; sessionId: string; linear: LinearMoveResult }
