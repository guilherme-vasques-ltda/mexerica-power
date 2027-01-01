// Mexerica: pi-acp writes a result that is only a picture as JSON, base64 included, and that text
// becomes the step. Here each part of such a result is sent as what it is, as other agents send it.
const isPicture = (part) => part?.type === 'image' && typeof part.data === 'string'

/** A tool update whose result holds a picture, with the picture as a picture. */
export function piToolImages(message) {
  const update = message.params?.update
  const parts = update?.rawOutput?.content
  if (update?.sessionUpdate !== 'tool_call_update' || !Array.isArray(parts)) return message
  if (!parts.some(isPicture)) return message
  const content = parts
    .filter((part) => isPicture(part) || (part?.type === 'text' && part.text))
    .map((part) => ({
      type: 'content',
      content: isPicture(part)
        ? { type: 'image', data: part.data, mimeType: part.mimeType }
        : { type: 'text', text: part.text },
    }))
  return { ...message, params: { ...message.params, update: { ...update, content } } }
}
