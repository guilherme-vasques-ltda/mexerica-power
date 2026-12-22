import { z } from 'zod'

import {
  MAX_DRAFT_BODY_LENGTH,
  MAX_DRAFT_RECIPIENT_LENGTH,
  MAX_DRAFT_SUBJECT_LENGTH,
} from '../limits.mjs'
import { escapeMarkdown, plainLineSchema, plainTextSchema } from '../plain-text.mjs'

export const messageDraftPropsSchema = z
  .object({
    to: plainLineSchema(MAX_DRAFT_RECIPIENT_LENGTH).optional(),
    subject: plainLineSchema(MAX_DRAFT_SUBJECT_LENGTH).optional(),
    body: plainTextSchema(MAX_DRAFT_BODY_LENGTH),
  })
  .strict()

export const MESSAGE_DRAFT_LIMITS = Object.freeze({
  maxRecipientLength: MAX_DRAFT_RECIPIENT_LENGTH,
  maxSubjectLength: MAX_DRAFT_SUBJECT_LENGTH,
  maxBodyLength: MAX_DRAFT_BODY_LENGTH,
})

export function messageDraftToMarkdown(block) {
  const { to, subject, body } = block.props
  const parts = []

  if (to) parts.push(`→ ${escapeMarkdown(to)}`)
  if (subject) parts.push(`**${escapeMarkdown(subject)}**`)
  parts.push(escapeMarkdown(body))

  return parts.join('\n\n')
}

export const messageDraftBlockSpec = Object.freeze({
  type: 'message-draft',
  version: 1,
  schema: messageDraftPropsSchema,
  toMarkdown: messageDraftToMarkdown,
  limits: MESSAGE_DRAFT_LIMITS,
  generatedFallbackOnly: true,
})
