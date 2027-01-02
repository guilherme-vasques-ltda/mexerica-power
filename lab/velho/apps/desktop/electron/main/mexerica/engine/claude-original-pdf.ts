import { originalPdfInstructions, withOriginalPdf } from './original-pdf.ts'

import type { OriginalPdfAdmission } from './original-pdf.ts'

type Part =
  | { type: 'text'; text: string }
  | {
      type: 'document'
      source: { type: 'base64'; media_type: 'application/pdf'; data: string }
      citations: { enabled: true }
    }
type Request = {
  model: string
  system: string
  max_tokens: number
  messages: [{ role: 'user'; content: Part[] }]
}

export function withClaudeOriginalPdf<T>(
  options: OriginalPdfAdmission,
  inspect: (body: Request, authorize: () => void) => T,
) {
  return withOriginalPdf(
    options,
    {
      identity: {
        provider: 'anthropic',
        channel: 'messages',
        model: options.route.model,
        operation: 'document',
      },
      protocol: 'anthropic-messages',
      savedFormat: 'anthropic-messages',
      baseUrl: 'https://api.anthropic.com/v1',
    },
    24_000_000,
    100,
    (data, authorize) => {
      const content: Part[] = [
        {
          type: 'document',
          source: { type: 'base64', media_type: 'application/pdf', data },
          citations: { enabled: true },
        },
        { type: 'text', text: options.prompt },
      ]

      try {
        return inspect(
          {
            model: options.route.model,
            system: originalPdfInstructions,
            max_tokens: 4096,
            messages: [{ role: 'user', content }],
          },
          authorize,
        )
      } finally {
        content.length = 0
      }
    },
  )
}
