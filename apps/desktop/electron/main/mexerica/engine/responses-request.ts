import { isDeepStrictEqual } from 'node:util'

import { attachmentError } from './responses-attachment-bytes.ts'

import type { withResponsesAttachments } from './responses-attachments.ts'

type Media = Parameters<Parameters<typeof withResponsesAttachments>[1]>[0]

const countFields = new Set([
  'model',
  'input',
  'instructions',
  'tools',
  'tool_choice',
  'text',
  'reasoning',
  'parallel_tool_calls',
  'truncation',
])

export function containsResponsesMedia(input: unknown) {
  const pending: unknown[] = [input]
  const seen = new WeakSet<object>()

  while (pending.length) {
    const value = pending.pop()

    if (
      typeof value === 'string' &&
      /data:(?:application\/pdf|audio\/[^;,]+);base64,/iu.test(value)
    )
      return true
    if (!value || typeof value !== 'object' || seen.has(value)) continue
    seen.add(value)
    const fields = value as Record<string, unknown>

    if (
      fields.type === 'input_file' ||
      fields.type === 'input_audio' ||
      'file_data' in fields ||
      'audio_url' in fields
    )
      return true
    for (const field of Object.values(fields)) pending.push(field)
  }

  return false
}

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

function functionTools(tools: unknown) {
  return (
    tools === undefined ||
    (Array.isArray(tools) &&
      tools.every(
        (tool: unknown) =>
          tool && typeof tool === 'object' && 'type' in tool && tool.type === 'function',
      ))
  )
}

export function statelessResponses(body: Record<string, unknown>) {
  return (
    body.store === false &&
    !('previous_response_id' in body) &&
    !('conversation' in body) &&
    !('background' in body) &&
    functionTools(body.tools)
  )
}

export function statelessResponsesCount(body: Record<string, unknown>) {
  if (
    !Array.isArray(body.input) ||
    !Object.keys(body).every((field) => countFields.has(field)) ||
    body.truncation !== 'disabled' ||
    !functionTools(body.tools)
  )
    return false
  const pending: unknown[] = [...body.input]

  while (pending.length) {
    const item = pending.pop()

    if (!item || typeof item !== 'object') continue
    const fields = item as Record<string, unknown>

    if (fields.type === 'input_video' || fields.type === 'item_reference') return false
    for (const child of Object.values(fields))
      if (child && typeof child === 'object') pending.push(child)
  }

  return true
}
