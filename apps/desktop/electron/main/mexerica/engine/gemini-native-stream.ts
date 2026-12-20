import { parseSseEvent } from '../../../agent/stream-errors.ts'

export const geminiFailure = () => new Error('Gemini native turn unavailable')

export const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
export const modelId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(value)
export const functionName = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z_][a-zA-Z0-9_.:-]{0,63}$/u.test(value)

export type GeminiPart = Readonly<Record<string, unknown>>
export type GeminiCall = { name: string; args: Record<string, unknown>; id?: string }
type Receive = {
  model: (model: string) => void
  text: (value: string) => void
  current: () => void
}

const delimiter = /\r?\n\r?\n/u
const maxStream = 8 * 1024 * 1024
const maxEvents = 8192

async function* events(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const cancel = () => {
    void reader.cancel().catch(() => null)
  }
  let buffer = ''
  let size = 0
  let count = 0

  signal.addEventListener('abort', cancel, { once: true })
  try {
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()

      signal.throwIfAborted()
      if (done) break
      size += value.byteLength
      if (size > maxStream) throw geminiFailure()
      buffer += decoder.decode(value, { stream: true })

      for (let boundary = delimiter.exec(buffer); boundary; boundary = delimiter.exec(buffer)) {
        const event = parseSseEvent(buffer.slice(0, boundary.index))

        buffer = buffer.slice(boundary.index + boundary[0].length)
        if (++count > maxEvents) throw geminiFailure()
        if (event !== null) yield event
      }
    }
    if ((buffer + decoder.decode()).trim()) throw geminiFailure()
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}

function readFunction(value: unknown): GeminiCall {
  if (
    !object(value) ||
    !functionName(value.name) ||
    (value.args !== undefined && !object(value.args)) ||
    (value.id !== undefined &&
      (typeof value.id !== 'string' || !value.id.length || value.id.length > 256)) ||
    value.partialArgs !== undefined ||
    (value.willContinue !== undefined && value.willContinue !== false)
  )
    throw geminiFailure()

  return { name: value.name, args: value.args ?? {}, id: value.id }
}

function candidate(event: Record<string, unknown>) {
  if (event.candidates === undefined) return
  if (!Array.isArray(event.candidates) || event.candidates.length > 1) throw geminiFailure()
  if (!event.candidates.length) return
  const first: unknown = event.candidates[0]

  if (!object(first) || (first.index !== undefined && first.index !== 0)) throw geminiFailure()

  return first
}

function readParts(content: unknown) {
  if (content === undefined) return []
  if (!object(content) || (content.role !== undefined && content.role !== 'model'))
    throw geminiFailure()
  const parts: unknown = content.parts

  if (parts === undefined) return []
  if (!Array.isArray(parts) || !parts.every(object)) throw geminiFailure()

  return parts as GeminiPart[]
}

function collectPart(part: GeminiPart, calls: GeminiCall[], show: (text: string) => void) {
  if (
    (part.thoughtSignature !== undefined && typeof part.thoughtSignature !== 'string') ||
    (part.thought !== undefined && typeof part.thought !== 'boolean') ||
    Object.keys(part).some(
      (key) => !['text', 'thought', 'thoughtSignature', 'functionCall'].includes(key),
    )
  )
    throw geminiFailure()
  if (part.functionCall !== undefined) {
    if (part.text !== undefined) throw geminiFailure()
    calls.push(readFunction(part.functionCall))
  }
  if (part.text !== undefined) {
    if (typeof part.text !== 'string') throw geminiFailure()
    if (part.thought !== true && part.text) show(part.text)
  }
}

function geminiBody(response: Response) {
  const body = response.body

  if (
    !body ||
    !/^text\/event-stream(?:\s*;|$)/iu.test(response.headers.get('content-type') ?? '')
  ) {
    void body?.cancel().catch(() => null)
    throw geminiFailure()
  }

  return body
}

function completedCandidate(item: Record<string, unknown> | undefined) {
  const reason = item?.finishReason

  if (typeof reason === 'string' && reason !== 'FINISH_REASON_UNSPECIFIED') return reason
}

export async function readGeminiStream(response: Response, signal: AbortSignal, receive: Receive) {
  const body = geminiBody(response)
  const parts: GeminiPart[] = []
  const calls: GeminiCall[] = []
  const pending: string[] = []
  let reportedModel: string | undefined
  let finish: string | undefined
  let usage: Record<string, unknown> | undefined

  const show = (text: string) => {
    signal.throwIfAborted()
    if (reportedModel) receive.text(text)
    else pending.push(text)
  }
  const confirmModel = (value: unknown) => {
    if (value === undefined) return
    if (!modelId(value) || (reportedModel && reportedModel !== value)) throw geminiFailure()
    receive.model(value)
    reportedModel = value
    for (const text of pending.splice(0)) show(text)
  }

  for await (const event of events(body, signal)) {
    receive.current()
    if (!object(event) || event.error !== undefined) throw geminiFailure()
    confirmModel(event.modelVersion)
    const item = candidate(event)

    if (item && finish) throw geminiFailure()
    for (const part of readParts(item?.content)) {
      collectPart(part, calls, show)
      parts.push(part)
    }
    finish ??= completedCandidate(item)
    if (finish && object(event.usageMetadata)) usage = event.usageMetadata
  }

  return {
    parts,
    calls,
    complete: finish === 'STOP' && reportedModel !== undefined,
    usage: finish && reportedModel ? usage : undefined,
  }
}
