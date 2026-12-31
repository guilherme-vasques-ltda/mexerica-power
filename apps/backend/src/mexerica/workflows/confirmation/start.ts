// What a start must carry when the workflow waits for a confirmation (MEP-1790, MEP-2636).
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { blockedUrlReason } from '@/lib/net/safe-outbound'

import { confirmationReference, MAX_CONFIRMATION_LINK } from './model'
import { checkConfirmationSources, workflowHasConfirmation } from './source'

import type { WorkflowDefinition } from '../policy'

type Start = {
  input?: string
  confirmationRequest?: string
  confirmationLink?: string
  startedBy: string
  askedByOthers?: true
}

/** The address a person will open, under the rule every configured outbound destination passes. */
export function safeConfirmationLink(raw: string): string | null {
  if (raw.length > MAX_CONFIRMATION_LINK || blockedUrlReason(raw)) return null
  const url = new URL(raw)

  return url.protocol === 'https:' ? url.href : null
}

export async function confirmationStart(definition: WorkflowDefinition, start: Start, now: Date) {
  const { teamId, createdBy, stages } = definition

  if (!workflowHasConfirmation(definition)) {
    if (start.confirmationLink !== undefined)
      throw new AppError(400, 'invalid_confirmation_link', 'This workflow takes no link')

    return {}
  }
  if (!config.mexericaWorkflowConfirmations)
    throw new AppError(409, 'confirmations_off', 'Workflow confirmations are switched off')
  const request = confirmationReference.safeParse(start.confirmationRequest ?? start.input?.trim())

  if (!request.success)
    throw new AppError(400, 'invalid_confirmation_request', 'Provide an exact request reference')
  let link: string | undefined

  if (start.confirmationLink !== undefined) {
    // The link is shown to the creator as the place to act, so nobody else may choose it.
    if (start.startedBy !== createdBy || start.askedByOthers)
      throw new AppError(
        403,
        'confirmation_link_owner_only',
        'Only the workflow creator can attach a link',
      )
    link = safeConfirmationLink(start.confirmationLink) ?? undefined
    if (!link)
      throw new AppError(
        400,
        'invalid_confirmation_link',
        'Use a public https link without a login',
      )
  }
  await checkConfirmationSources(stages, teamId, createdBy, now)

  return { confirmationRequest: request.data, ...(link ? { confirmationLink: link } : {}) }
}
