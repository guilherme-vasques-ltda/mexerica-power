import { AppError } from '@/lib/errors'

import { isDirectConversation, linearProvenance, verifiedTurnActor } from './tool-runtime'
import {
  commentArgs,
  createIssueArgs,
  createLabelArgs,
  linkConversationArgs,
  linkPrArgs,
  projectUpdateArgs,
  relateIssuesArgs,
  setCycleProjectArgs,
  setLabelsArgs,
  setStatusArgs,
  updateIssueArgs,
} from './tool-args'

import type { LinearAccessAccount } from './access'
import type { LinearToolDeps } from './tool-runtime'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ResolvedProvenance } from '../connector-provenance'
import type { z } from 'zod'

export type WriteArgs = {
  createIssue: z.infer<typeof createIssueArgs>
  createLabel: z.infer<typeof createLabelArgs>
  projectUpdate: z.infer<typeof projectUpdateArgs>
  comment: z.infer<typeof commentArgs>
  updateIssue: z.infer<typeof updateIssueArgs>
  setStatus: z.infer<typeof setStatusArgs>
  setLabels: z.infer<typeof setLabelsArgs>
  setCycleProject: z.infer<typeof setCycleProjectArgs>
  linkPr: z.infer<typeof linkPrArgs>
  relateIssues: z.infer<typeof relateIssuesArgs>
  linkConversation: z.infer<typeof linkConversationArgs>
}

export type WriteMode = 'direct' | 'content'

/**
 * Edit verbs require the person's own direct chat with this Bot. Creating content or commenting
 * outside it needs a verified turn actor for a workspace account and gets a provenance stamp.
 */
export async function prepareAndCheckWrite(
  ctx: PreviewToolContext,
  account: LinearAccessAccount,
  deps: LinearToolDeps,
  mode: WriteMode,
): Promise<{ provenance: ResolvedProvenance; direct: boolean }> {
  const direct = await isDirectConversation(ctx, deps)

  if (mode === 'direct' && !direct)
    throw new AppError(
      403,
      'linear_not_allowed',
      'Change Linear issues only in a direct chat with the Bot, never in a group or automation.',
    )
  if (account.source === 'workspace' && !(await verifiedTurnActor(ctx, deps)))
    throw new AppError(
      403,
      'linear_not_allowed',
      'Verify who is asking before writing to this team Linear account.',
    )
  if (direct) return { provenance: { kind: 'owner_direct' }, direct }

  return { provenance: await linearProvenance(ctx, deps), direct }
}
