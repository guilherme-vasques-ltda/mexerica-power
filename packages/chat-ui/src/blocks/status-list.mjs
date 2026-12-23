import { z } from 'zod'

import {
  MAX_STATUS_DETAIL_LENGTH,
  MAX_STATUS_ITEMS,
  MAX_STATUS_LABEL_LENGTH,
  MAX_TITLE_LENGTH,
} from '../limits.mjs'
import { escapeMarkdown, plainLineSchema } from '../plain-text.mjs'

/** In the order a list shows them: problems first. */
export const STATUS_LIST_STATUSES = ['failed', 'waiting', 'done']

const STATUS_SYMBOL = { failed: '✗', waiting: '…', done: '✓' }

export const statusListItemSchema = z
  .object({
    label: plainLineSchema(MAX_STATUS_LABEL_LENGTH),
    status: z.enum(STATUS_LIST_STATUSES),
    detail: plainLineSchema(MAX_STATUS_DETAIL_LENGTH).optional(),
  })
  .strict()

export const statusListPropsSchema = z
  .object({
    title: plainLineSchema(MAX_TITLE_LENGTH),
    items: z.array(statusListItemSchema).min(1).max(MAX_STATUS_ITEMS),
  })
  .strict()

export const STATUS_LIST_LIMITS = Object.freeze({
  maxTitleLength: MAX_TITLE_LENGTH,
  minItems: 1,
  maxItems: MAX_STATUS_ITEMS,
  maxLabelLength: MAX_STATUS_LABEL_LENGTH,
  maxDetailLength: MAX_STATUS_DETAIL_LENGTH,
})

/** Problems first, then what waits, then what is done; the Bot's order is kept within each. */
export function sortStatusItems(items) {
  return STATUS_LIST_STATUSES.flatMap((status) => items.filter((item) => item.status === status))
}

export function statusListToMarkdown(block) {
  const { title, items } = block.props
  const lines = sortStatusItems(items).map(({ label, status, detail }) => {
    const text = detail ? `${label}: ${detail}` : label

    return `- ${STATUS_SYMBOL[status]} ${escapeMarkdown(text)}`
  })

  return `**${escapeMarkdown(title)}**\n\n${lines.join('\n')}`
}

export const statusListBlockSpec = Object.freeze({
  type: 'status-list',
  version: 1,
  schema: statusListPropsSchema,
  toMarkdown: statusListToMarkdown,
  limits: STATUS_LIST_LIMITS,
  generatedFallbackOnly: true,
})
