type Item = Record<string, unknown>
type Prefix = { authority: string; length: number; digest: string }
export type SummarySource = Prefix & { input: Item[]; key: string }
export type PreparedSummary = Prefix & { items: Item[] }
const MAX_BYTES = 8 * 1024 * 1024

function object(value: unknown): Item | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Item) : undefined
}

function hasMedia(value: unknown): boolean {
  const todo = [value]

  while (todo.length) {
    const item = todo.pop()

    if (Array.isArray(item)) {
      for (const part of item) todo.push(part)
      continue
    }
    const field = object(item)

    if (!field) continue
    if (
      [
        'input_image',
        'input_file',
        'input_video',
        'input_audio',
        'item_reference',
        'computer_screenshot',
      ].includes(String(field.type)) ||
      'image_url' in field ||
      'file_data' in field ||
      'audio_url' in field
    )
      return true
    for (const part of Object.values(field)) todo.push(part)
  }

  return false
}

function compactItems(value: unknown): Item[] | undefined {
  const response = object(value)
  const usage = object(response?.usage)
  const input = usage?.input_tokens
  const output = usage?.output_tokens

  if (
    response?.object !== 'response.compaction' ||
    !Array.isArray(response.output) ||
    !Number.isSafeInteger(input) ||
    !Number.isSafeInteger(output) ||
    (output as number) <= 0 ||
    (output as number) >= (input as number)
  )
    return
  let compacted = false
  const items: Item[] = []

  for (const [i, raw] of response.output.entries()) {
    const item = object(raw)

    if (
      item?.type === 'compaction' &&
      i === response.output.length - 1 &&
      typeof item.id === 'string' &&
      item.id.startsWith('cmp_') &&
      typeof item.encrypted_content === 'string' &&
      item.encrypted_content.length > 0
    ) {
      items.push({
        type: 'compaction',
        id: item.id,
        encrypted_content: item.encrypted_content,
      })
      compacted = true
    } else if (
      item?.type === 'message' &&
      item.role === 'user' &&
      Array.isArray(item.content) &&
      item.content.every((part) => {
        const field = object(part)

        return field?.type === 'input_text' && typeof field.text === 'string'
      })
    ) {
      items.push({
        type: 'message',
        role: 'user',
        content: item.content.map(({ text }) => ({ type: 'input_text', text })),
      })
    } else return
  }

  if (compacted) return items
}

export async function prepareOpenAiSummary(
  source: SummarySource,
  model: string,
  key: () => Promise<string | null>,
  signal: AbortSignal,
  send: typeof fetch = fetch,
): Promise<PreparedSummary | undefined> {
  if (!source.input.length || hasMedia(source.input)) return
  const body = JSON.stringify({ model, input: source.input, prompt_cache_key: source.key })

  if (Buffer.byteLength(body) > MAX_BYTES) return
  const credential = await key()

  signal.throwIfAborted()
  if (!credential?.startsWith('sk-')) return
  const response = await send('https://api.openai.com/v1/responses/compact', {
    method: 'POST',
    headers: { authorization: `Bearer ${credential}`, 'content-type': 'application/json' },
    redirect: 'error',
    body,
    signal,
  })

  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    await response.body?.cancel()

    return
  }
  const reader = response.body?.getReader()

  if (!reader) return
  const chunks: Uint8Array[] = []
  let size = 0

  try {
    for (;;) {
      const part: { done: boolean; value?: Uint8Array } = await reader.read()

      if (part.done || !part.value) break
      size += part.value.byteLength
      if (size > MAX_BYTES) return
      chunks.push(part.value)
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  signal.throwIfAborted()
  const items = compactItems(JSON.parse(Buffer.concat(chunks).toString('utf8')))

  if (items) {
    const { authority, digest, length } = source

    return { authority, digest, length, items }
  }
}
