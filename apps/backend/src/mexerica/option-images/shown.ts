// Only the owner's card carries a picture's reference. A call as the transcript keeps it, and a
// card read by anyone else, keep the words.
type Json = Record<string, unknown>

/** The keys a dispatcher wraps a call's arguments in, sometimes as JSON text. */
const WRAPPED = new Set(['arguments', 'tool_input'])

// Dates and ids stay as they are.
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

function withoutImage(detail: unknown): unknown {
  if (!isObject(detail)) return detail
  const { image: _image, ...words } = detail

  return words
}

function unwrapped(text: unknown): unknown {
  if (typeof text !== 'string' || !text.includes('optionDetails')) return withoutOptionImages(text)
  try {
    return JSON.stringify(withoutOptionImages(JSON.parse(text) as unknown))
  } catch {
    return ''
  }
}

/** At any depth of a card or a call's input. */
export function withoutOptionImages<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item: unknown) => withoutOptionImages(item)) as T
  if (!isObject(value)) return value

  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => {
      if (key === 'optionDetails' && Array.isArray(inner)) return [key, inner.map(withoutImage)]

      return [key, WRAPPED.has(key) ? unwrapped(inner) : withoutOptionImages(inner)]
    }),
  ) as T
}
