import { z } from 'zod'

import {
  MAX_BODY_LENGTH,
  MAX_LINK_LABEL_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_URL_LENGTH,
} from '../limits.mjs'
import { safeUrlSchema } from '../url.mjs'

export const CALLOUT_TONES = ['note', 'tip', 'important', 'warning', 'caution', 'success']

const GITHUB_MARKER = {
  note: 'NOTE',
  tip: 'TIP',
  important: 'IMPORTANT',
  warning: 'WARNING',
  caution: 'CAUTION',
  success: 'TIP',
}

export const calloutLinkSchema = z
  .object({
    label: z.string().trim().min(1).max(MAX_LINK_LABEL_LENGTH),
    url: safeUrlSchema,
  })
  .strict()

export const calloutPropsSchema = z
  .object({
    tone: z.enum(CALLOUT_TONES),
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
    body: z.string().trim().min(1).max(MAX_BODY_LENGTH),
    link: calloutLinkSchema.optional(),
  })
  .strict()

export const CALLOUT_LIMITS = Object.freeze({
  maxTitleLength: MAX_TITLE_LENGTH,
  maxBodyLength: MAX_BODY_LENGTH,
  maxLinkLabelLength: MAX_LINK_LABEL_LENGTH,
  maxUrlLength: MAX_URL_LENGTH,
})

function escapeLinkLabel(label) {
  return label.replaceAll('[', '\\[').replaceAll(']', '\\]')
}

export function calloutToMarkdown(block) {
  const { tone, title, body, link } = block.props
  const marker = GITHUB_MARKER[tone]
  const resolvedTitle = title ?? (tone === 'success' ? 'Sucesso' : undefined)
  const header = resolvedTitle ? `> [!${marker}] ${resolvedTitle}` : `> [!${marker}]`

  const bodyLines = body.replaceAll('\r\n', '\n').split('\n')
  const lines = [header, ...bodyLines.map((line) => (line.length > 0 ? `> ${line}` : '>'))]

  if (link) {
    lines.push(`> [${escapeLinkLabel(link.label)}](${link.url})`)
  }

  return lines.join('\n')
}

export const calloutBlockSpec = Object.freeze({
  type: 'callout',
  version: 1,
  schema: calloutPropsSchema,
  toMarkdown: calloutToMarkdown,
  limits: CALLOUT_LIMITS,
})
