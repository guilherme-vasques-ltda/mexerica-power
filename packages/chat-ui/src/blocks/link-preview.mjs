import { z } from 'zod'

import { MAX_DESCRIPTION_LENGTH, MAX_TITLE_LENGTH, MAX_URL_LENGTH } from '../limits.mjs'
import { safeHttpsUrlSchema } from '../url.mjs'

/**
 * A link the Bot cites, drawn as a card (MEP-1100). The title and description are the Bot's
 * suggestion; the app asks this server for the page's own, which the server fetches itself.
 */
export const linkPreviewPropsSchema = z
  .object({
    url: safeHttpsUrlSchema,
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
    description: z.string().trim().min(1).max(MAX_DESCRIPTION_LENGTH).optional(),
  })
  .strict()

export const LINK_PREVIEW_LIMITS = Object.freeze({
  maxTitleLength: MAX_TITLE_LENGTH,
  maxDescriptionLength: MAX_DESCRIPTION_LENGTH,
  maxUrlLength: MAX_URL_LENGTH,
})

const escapeLabel = (text) => text.replace(/[\\[\]]/g, (char) => `\\${char}`)

export function linkPreviewToMarkdown(block) {
  const { url, title } = block.props
  return title ? `[${escapeLabel(title)}](<${url}>)` : `<${url}>`
}

export const linkPreviewBlockSpec = Object.freeze({
  type: 'link-preview',
  version: 1,
  schema: linkPreviewPropsSchema,
  toMarkdown: linkPreviewToMarkdown,
  limits: LINK_PREVIEW_LIMITS,
})
