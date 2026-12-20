import { z } from 'zod'

import {
  MAX_SOURCE_DOMAIN_LENGTH,
  MAX_SOURCE_FILE_NAME_LENGTH,
  MAX_SOURCE_SNIPPET_LENGTH,
  MAX_SOURCES_ITEMS,
  MAX_TITLE_LENGTH,
  MAX_URL_LENGTH,
} from '../limits.mjs'
import { safeUrlSchema } from '../url.mjs'

export const sourceFileRefSchema = z
  .object({
    name: z.string().trim().min(1).max(MAX_SOURCE_FILE_NAME_LENGTH),
    page: z.number().int().positive().optional(),
  })
  .strict()

export const sourceItemSchema = z
  .object({
    id: z.number().int().positive(),
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH),
    url: safeUrlSchema.optional(),
    domain: z.string().trim().min(1).max(MAX_SOURCE_DOMAIN_LENGTH).optional(),
    fileRef: sourceFileRefSchema.optional(),
    snippet: z.string().trim().min(1).max(MAX_SOURCE_SNIPPET_LENGTH).optional(),
  })
  .strict()

export const sourcesPropsSchema = z
  .object({
    title: z.string().trim().min(1).max(MAX_TITLE_LENGTH).optional(),
    items: z.array(sourceItemSchema).min(1).max(MAX_SOURCES_ITEMS),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set()
    for (let i = 0; i < value.items.length; i += 1) {
      const id = value.items[i].id
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items', i, 'id'],
          message: `Duplicate source id: ${id}`,
        })
      }
      seen.add(id)
    }
  })

export const SOURCES_LIMITS = Object.freeze({
  maxTitleLength: MAX_TITLE_LENGTH,
  minItems: 1,
  maxItems: MAX_SOURCES_ITEMS,
  maxSnippetLength: MAX_SOURCE_SNIPPET_LENGTH,
  maxUrlLength: MAX_URL_LENGTH,
})

function resolveDomain(item) {
  if (item.domain) return item.domain
  if (item.url && item.url.toLowerCase().startsWith('https://')) {
    try {
      return new URL(item.url).hostname
    } catch {
      return undefined
    }
  }
  return undefined
}

function formatSourceItem(item) {
  const domain = resolveDomain(item)
  if (item.url) {
    const suffix = domain ? ` — ${domain} (${item.url})` : ` (${item.url})`
    return `- [${item.id}] ${item.title}${suffix}`
  }
  if (item.fileRef) {
    const pagePart = item.fileRef.page ? ` (p. ${item.fileRef.page})` : ''
    return `- [${item.id}] ${item.title} — ${item.fileRef.name}${pagePart}`
  }
  const suffix = domain ? ` — ${domain}` : ''
  return `- [${item.id}] ${item.title}${suffix}`
}

export function sourcesToMarkdown(block) {
  const { title, items } = block.props
  const heading = `${title ?? 'Fontes'}:`
  const list = items.map(formatSourceItem).join('\n')
  return `${heading}\n\n${list}`
}

export const sourcesBlockSpec = Object.freeze({
  type: 'sources',
  version: 1,
  schema: sourcesPropsSchema,
  toMarkdown: sourcesToMarkdown,
  limits: SOURCES_LIMITS,
})
