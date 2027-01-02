import { record } from '../../../../shared/mexerica/json-shape.ts'

import { containsProviderKey } from '../compatible-provider-response.ts'

import { attachmentError } from './responses-attachment-bytes.ts'
import { attachmentReferences } from './responses-attachment-coverage.ts'

export type PdfProvider = 'anthropic' | 'google'
type Request = {
  provider: PdfProvider
  model: string
  key: string
  signal: AbortSignal
  authorize: () => Promise<void>
  body: object
  transport: typeof fetch
}

const rejected = () => attachmentError('unavailable')
const maxResponse = 512_000
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

async function json(response: Response) {
  const body = response.body

  if (
    !body ||
    !response.ok ||
    response.headers.get('content-type')?.split(';')[0] !== 'application/json'
  ) {
    void body?.cancel().catch(() => undefined)
    throw rejected()
  }
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let text = ''

  try {
    for (;;) {
      const part = await reader.read()

      if (part.done) break
      const chunk: unknown = part.value

      if (!(chunk instanceof Uint8Array)) throw rejected()
      bytes += chunk.byteLength
      if (bytes > maxResponse) throw rejected()
      text += decoder.decode(chunk, { stream: true })
    }

    return record(JSON.parse(text + decoder.decode()))
  } catch {
    void reader.cancel().catch(() => undefined)
    throw rejected()
  } finally {
    reader.releaseLock()
  }
}

function claudePage(value: unknown) {
  const citation = record(value)
  const page = citation?.start_page_number
  const excerpt = citation?.cited_text

  if (
    citation?.type === 'page_location' &&
    citation.document_index === 0 &&
    typeof page === 'number' &&
    Number.isSafeInteger(page) &&
    page > 0 &&
    citation.end_page_number === page + 1 &&
    typeof excerpt === 'string' &&
    excerpt.trim() &&
    excerpt.length <= 300
  )
    return [{ attachment: 1, kind: 'pdf' as const, page, excerpt }]

  return []
}

function claude(reply: Record<string, unknown>, model: string) {
  if (reply.model !== model || reply.stop_reason !== 'end_turn') throw rejected()
  const parts = array(reply.content).map(record)
  const text = parts
    .flatMap((part) => (part?.type === 'text' && typeof part.text === 'string' ? [part.text] : []))
    .join('\n')
  const evidence = parts.flatMap((part) =>
    part?.type === 'text' ? array(part.citations).flatMap(claudePage) : [],
  )

  return { text, evidence }
}

function gemini(reply: Record<string, unknown>, model: string) {
  const [candidate] = array(reply.candidates).map(record)

  if (reply.modelVersion !== model || candidate?.finishReason !== 'STOP') throw rejected()
  const text = array(record(candidate.content)?.parts)
    .map(record)
    .flatMap((part) => (typeof part?.text === 'string' && part.thought !== true ? [part.text] : []))
    .join('\n')

  return {
    text,
    evidence: attachmentReferences([{ role: 'assistant', content: [{ type: 'text', text }] }]),
  }
}

export async function sendOriginalPdf({
  provider,
  model,
  key,
  signal,
  body,
  authorize,
  transport,
}: Request) {
  if (!/^[A-Za-z0-9_.-]{1,128}$/u.test(model) || !key) throw rejected()
  const anthropic = provider === 'anthropic'
  const destination = anthropic
    ? 'https://api.anthropic.com/v1/messages'
    : `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`
  const headers = new Headers({ 'content-type': 'application/json' })

  headers.set(anthropic ? 'x-api-key' : 'x-goog-api-key', key)
  if (anthropic) headers.set('anthropic-version', '2023-06-01')
  const payload = JSON.stringify(body)
  const lifetime = AbortSignal.any([signal, AbortSignal.timeout(60_000)])

  await authorize()
  lifetime.throwIfAborted()
  const upstream = await transport(destination, {
    method: 'POST',
    headers,
    body: payload,
    redirect: 'manual',
    signal: lifetime,
  })
  const reply = await json(upstream)

  await authorize()
  lifetime.throwIfAborted()
  if (!reply) throw rejected()
  const result = anthropic ? claude(reply, model) : gemini(reply, model)

  if (!result.text.trim() || containsProviderKey(JSON.stringify(result), key)) throw rejected()

  return { ...result, evidence: result.evidence.slice(0, 64) }
}
