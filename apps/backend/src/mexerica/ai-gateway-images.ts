// The images an IA do Mexerica request may carry: sent whole by the person, never an address the
// provider would fetch, and only on a route the server says takes them. What one costs is not its
// bytes, so each is held at the most tokens one may use (MEXERICA_AI_GATEWAY_IMAGE_TOKENS).
type Json = Record<string, unknown>

const INLINE = /^data:image\/(?:png|jpeg|webp|gif);base64,/u

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function inlineImage(part: unknown): string | undefined {
  if (!isObject(part) || part.type !== 'image_url' || !isObject(part.image_url)) return
  const { url } = part.image_url

  return typeof url === 'string' && INLINE.test(url) ? url : undefined
}

/** Whether a message may hold this part: providers read an image only from the person. */
export const imagePart = (message: Json, part: unknown) =>
  message.role === 'user' && inlineImage(part) !== undefined

/** How many images the payload carries, and how many of its bytes are theirs. */
export function carriedImages({ messages }: Json) {
  const urls = (Array.isArray(messages) ? messages : []).flatMap((message: unknown) =>
    isObject(message) && Array.isArray(message.content)
      ? message.content.flatMap((part: unknown) => inlineImage(part) ?? [])
      : [],
  )

  return { count: urls.length, bytes: urls.reduce((sum, url) => sum + Buffer.byteLength(url), 0) }
}
