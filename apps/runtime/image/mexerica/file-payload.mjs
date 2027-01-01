// Mexerica: which provider takes a file as it is, and how a request carries it. Pi knows only text
// and images, so the file enters the request itself, right before it is sent.
const host = (model) => {
  try {
    const { protocol, hostname } = new URL(model.baseUrl)
    return protocol === 'https:' ? hostname : ''
  } catch {
    return ''
  }
}
const OPENAI_MODELS = new Set(['gpt-6.3-astra'])
const GEMINI_VIDEO = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.1-pro-preview',
])
const PROVIDER_NAMES = {
  'api.anthropic.com': 'Anthropic',
  'api.openai.com': 'OpenAI',
  'generativelanguage.googleapis.com': 'Google',
}
const FRAME_APIS = new Set([
  'anthropic-messages',
  'openai-responses',
  'openai-completions',
  'google-generative-ai',
])

/** Who gets the file, by its address: a connection made with a key has an id of its own. */
export const providerName = (model) =>
  PROVIDER_NAMES[host(model)] ?? (host(model) || model.provider)

/**
 * What the model takes: `count` files a message, `bytes` in all, `pages` a PDF, and how each kind
 * goes: whole ('file') or as still images ('frames'). A kind that is absent does not go.
 */
export function fileRoute(model, { apiKey, google }) {
  const frames = FRAME_APIS.has(model.api) && model.input?.includes('image') && { video: 'frames' }
  const route = {
    count: 1,
    bytes: 25_000_000,
    pages: 0,
    images: Boolean(frames),
    kinds: { ...frames },
  }
  if (!apiKey) return route
  const api = `${model.api} ${host(model)}`
  if (api === 'anthropic-messages api.anthropic.com')
    return { ...route, bytes: 24_000_000, pages: 100, kinds: { ...frames, pdf: 'file' } }
  if (api === 'openai-responses api.openai.com' && OPENAI_MODELS.has(model.id))
    return { ...route, count: 4, pages: Infinity, kinds: { ...frames, pdf: 'file', audio: 'file' } }
  // Google takes the file only where the connection says its billing and country allow it.
  if (
    google &&
    api === 'google-generative-ai generativelanguage.googleapis.com' &&
    model.id.startsWith('gemini-')
  )
    return {
      ...route,
      bytes: 14_000_000,
      pages: 1000,
      kinds: { ...frames, pdf: 'file', ...(GEMINI_VIDEO.has(model.id) && { video: 'file' }) },
    }
  return route
}

/** How one file goes: a video too big or of a format not taken whole goes as still images. */
export function fileMode(route, { kind, mime, size }) {
  const mode = route.kinds[kind]
  if (mode !== 'file' || kind !== 'video') return mode
  if (mime !== 'video/quicktime' && size <= route.bytes) return mode
  return route.images ? 'frames' : undefined
}

const dataUrl = ({ mime, data }) => `data:${mime};base64,${data}`
const openAiText = (text) => ({ type: 'input_text', text })
const chatText = (text) => ({ type: 'text', text })

const FORMATS = {
  'anthropic-messages': {
    messages: 'messages',
    content: 'content',
    text: chatText,
    file: ({ mime, data }) => ({
      type: mime === 'application/pdf' ? 'document' : 'image',
      source: { type: 'base64', media_type: mime, data },
    }),
  },
  'openai-responses': {
    messages: 'input',
    content: 'content',
    text: openAiText,
    file: (part) => {
      if (part.mime === 'application/pdf')
        return { type: 'input_file', filename: part.filename, file_data: dataUrl(part) }
      if (part.mime === 'audio/wav') return { type: 'input_audio', audio_url: dataUrl(part) }
      return { type: 'input_image', image_url: dataUrl(part), detail: 'auto' }
    },
  },
  'openai-completions': {
    messages: 'messages',
    content: 'content',
    text: chatText,
    file: (part) => ({ type: 'image_url', image_url: { url: dataUrl(part) } }),
  },
  'google-generative-ai': {
    messages: 'contents',
    content: 'parts',
    text: (text) => ({ text }),
    file: ({ mime, data }) => ({ inlineData: { mimeType: mime, data } }),
  },
}

/** Where the turn's own message is in a request, or -1: a summary quotes it but is not it. */
export function promptIndex(payload, api, prompt) {
  const format = FORMATS[api]
  const messages = format && payload?.[format.messages]
  if (!Array.isArray(messages)) return -1
  return messages.findLastIndex((message) => {
    if (message?.role !== 'user') return false
    const content = message[format.content]
    return Array.isArray(content)
      ? content.some((block) => block?.text === prompt)
      : content === prompt
  })
}

const uncached = (message) =>
  Array.isArray(message?.content)
    ? {
        ...message,
        content: message.content.map((block) => {
          if (!block || typeof block !== 'object') return block
          const { cache_control: _cache, ...rest } = block
          return rest
        }),
      }
    : message

/**
 * The request with the parts ahead of the turn's own text. Carrying a file, it also asks the
 * provider to keep nothing it can be told not to keep: no stored answer, no cache of the file.
 */
export function withParts(payload, api, index, parts) {
  const { messages: list, content: field, text, file } = FORMATS[api]
  const messages = [...payload[list]]
  const message = messages[index]
  const own = message[field]
  messages[index] = {
    ...message,
    [field]: [
      ...parts.map((part) => (part.data ? file(part) : text(part.text))),
      ...(Array.isArray(own) ? own : [text(own)]),
    ],
  }
  const next = { ...payload, [list]: messages }
  if (!parts.some((part) => part.data)) return next
  if (api === 'anthropic-messages') next.messages = messages.map(uncached)
  if (api === 'openai-responses') {
    delete next.prompt_cache_key
    delete next.prompt_cache_retention
    next.store = false
    next.prompt_cache_options = { mode: 'explicit' }
  }
  return next
}
