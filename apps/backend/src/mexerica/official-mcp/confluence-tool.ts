import { z } from 'zod'

export const TOOL = 'getConfluenceContent'

/** What the Bot sees of Atlassian's server, and all it may send. */
export const TOOLS = [
  {
    name: TOOL,
    description:
      'Read one Confluence page the person indicated. Works only with the full page link the person typed in the app, in their 1-on-1 chat with you (https://<site>.atlassian.net/wiki/spaces/<space>/pages/<id>/...). It cannot search, list spaces or pages, open links found inside a page, read comments or attachments, or change anything.',
    inputSchema: {
      type: 'object',
      properties: {
        content_url: {
          type: 'string',
          description: 'The full page link, exactly as the person sent it.',
        },
      },
      required: ['content_url'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
]

export const call = z.object({
  name: z.literal(TOOL),
  arguments: z.object({ content_url: z.string() }).strict(),
})
