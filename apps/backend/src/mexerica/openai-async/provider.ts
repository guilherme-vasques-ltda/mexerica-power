import { z } from 'zod'

import { ARTIFACT_SECONDS, MAX_OUTPUT_TOKENS, MAX_RESULT_BYTES, MODEL, remoteId } from './contract'
import { privateOpenAIRequest } from './privacy'

import type { ResultItem } from './contract'
import type { ReadableStreamDefaultReader } from 'node:stream/web'

const outputNode = z.object({
  type: z.string(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
})
const resultBody = z.object({
  status: z.string(),
  output: z.array(outputNode).optional(),
})
const remote = resultBody.extend({
  id: remoteId,
  output_file_id: remoteId.nullish(),
  error_file_id: remoteId.nullish(),
})

export type Remote = z.infer<typeof remote>

export class ProviderError extends Error {
  constructor(readonly status = 0) {
    super('OpenAI asynchronous request failed')
  }
}

function responseBody(input: string) {
  return {
    model: MODEL,
    input,
    max_output_tokens: MAX_OUTPUT_TOKENS,
    store: false,
    service_tier: 'default',
    tools: [],
  }
}

const expires = { anchor: 'created_at', seconds: ARTIFACT_SECONDS }

function json(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new ProviderError()
  }
}

async function readBounded(response: Response): Promise<string> {
  if (!response.body) return ''
  const reader = response.body.getReader() as unknown as ReadableStreamDefaultReader<Uint8Array>
  const decoder = new TextDecoder()
  let bytes = 0
  let result = ''

  try {
    for (;;) {
      const { value, done } = await reader.read()

      if (done) return result + decoder.decode()
      bytes += value.byteLength
      if (bytes > 512 * 1024) throw new ProviderError()
      result += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel().catch(() => null)
  }
}

export function resultItem(value: unknown, index: number): ResultItem {
  const parsed = resultBody.safeParse(value)

  if (parsed.success && ['completed', 'incomplete'].includes(parsed.data.status)) {
    const text = (parsed.data.output ?? [])
      .filter((output) => output.type === 'message')
      .flatMap((output) => output.content ?? [])
      .filter((content) => content.type === 'output_text')
      .map((content) => content.text ?? '')
      .join('\n')

    if (text && Buffer.byteLength(text) <= MAX_RESULT_BYTES)
      return { index, status: parsed.data.status === 'completed' ? 'completed' : 'partial', text }
  }

  return { index, status: 'unavailable' }
}

const batchLine = z.object({
  custom_id: z.string(),
  response: z.object({ status_code: z.literal(200), body: z.unknown().optional() }),
})

export function batchResults(text: string, count: number): ResultItem[] {
  const items: ResultItem[] = Array.from({ length: count }, (_, index) => ({
    index,
    status: 'unavailable',
  }))
  const seen = new Set<number>()

  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    let value: unknown

    try {
      value = json(line)
    } catch {
      continue
    }
    const parsed = batchLine.safeParse(value)

    if (!parsed.success || !/^item-[0-7]$/u.test(parsed.data.custom_id)) continue
    const index = Number(parsed.data.custom_id.slice(5))

    if (index >= count || seen.has(index)) continue
    seen.add(index)
    items[index] = resultItem(parsed.data.response.body, index)
  }

  return items
}

const collection = (id: string) => (id.startsWith('batch_') ? '/batches' : '/responses')

export function openAIProvider(apiKey: string, upstream: typeof fetch = fetch) {
  async function call(path: string, method: string, body?: object): Promise<string> {
    try {
      const multipart = body instanceof FormData
      const payload = multipart ? body : JSON.stringify(body)
      const response = await privateOpenAIRequest(() =>
        upstream(`https://api.openai.com/v1${path}`, {
          method,
          body: payload,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            ...(!multipart && body ? { 'Content-Type': 'application/json' } : {}),
          },
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        }),
      )

      if (response.ok) return await readBounded(response)
      await response.body?.cancel().catch(() => null)
      throw new ProviderError(response.status)
    } catch (error) {
      throw error instanceof ProviderError ? error : new ProviderError()
    }
  }

  async function getRemote(path: string, method: string, body?: object) {
    const parsed = remote.safeParse(json(await call(path, method, body)))

    if (!parsed.success) throw new ProviderError()

    return parsed.data
  }

  return {
    response: (input: string) =>
      getRemote('/responses', 'POST', { ...responseBody(input), background: true }),
    async upload(input: string[]) {
      const data = input
        .map((text, index) =>
          JSON.stringify({
            custom_id: `item-${String(index)}`,
            method: 'POST',
            url: '/v1/responses',
            body: responseBody(text),
          }),
        )
        .join('\n')
      const form = new FormData()

      form.set('purpose', 'batch')
      form.set('expires_after[anchor]', expires.anchor)
      form.set('expires_after[seconds]', String(expires.seconds))
      form.set('file', new Blob([`${data}\n`]), 'requests.jsonl')
      const parsed = z.object({ id: remoteId }).safeParse(json(await call('/files', 'POST', form)))

      if (!parsed.success || !/^file[-_]/u.test(parsed.data.id)) throw new ProviderError()

      return parsed.data.id
    },
    batch: (file: string) =>
      getRemote('/batches', 'POST', {
        input_file_id: file,
        endpoint: '/v1/responses',
        completion_window: '24h',
        output_expires_after: expires,
      }),
    async read(id: string) {
      const item = await getRemote(`${collection(id)}/${id}`, 'GET')

      if (item.id !== id) throw new ProviderError()

      return item
    },
    cancel: (id: string) => call(`${collection(id)}/${id}/cancel`, 'POST'),
    output: (file: string) => call(`/files/${file}/content`, 'GET'),
    async remove(id: string) {
      try {
        await call(`${id.startsWith('resp_') ? '/responses' : '/files'}/${id}`, 'DELETE')
      } catch (error) {
        if (!(error instanceof ProviderError) || error.status !== 404) throw error
      }
    },
  }
}

export type Provider = ReturnType<typeof openAIProvider>
