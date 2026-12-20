import { isDeepStrictEqual } from 'node:util'

import { attachmentError } from './responses-attachment-bytes.ts'
import { containsResponsesMedia } from './responses-request.ts'

import type { withResponsesAttachments } from './responses-attachments.ts'

type Media = Parameters<Parameters<typeof withResponsesAttachments>[1]>[0]

export function responsesAttachmentInput(
  media: Media,
  prompt: string,
  authorizeDispatch: () => void,
) {
  let submitted = false

  const apply = (body: Record<string, unknown>) => {
    const { input, instructions } = body

    if (!Array.isArray(input) || containsResponsesMedia(input)) throw attachmentError('unsupported')
    delete body.context_management
    if (submitted) return
    if (instructions !== undefined && typeof instructions !== 'string')
      throw attachmentError('unsupported')
    const last: unknown = input.at(-1)

    if (!last || typeof last !== 'object') throw attachmentError('unavailable')
    const message = last as Record<string, unknown>

    if (
      message.role !== 'user' ||
      !isDeepStrictEqual(message.content, [{ type: 'input_text', text: prompt }])
    )
      throw attachmentError('unavailable')
    authorizeDispatch()
    submitted = true
    delete body.prompt_cache_key
    delete body.prompt_cache_retention
    body.prompt_cache_options = { mode: 'explicit' }
    body.instructions = instructions
      ? `${instructions}\n\n${media.instructions}`
      : media.instructions
    input[input.length - 1] = { ...message, content: media.input[0].content }
  }

  return { apply, submitted: () => submitted }
}
