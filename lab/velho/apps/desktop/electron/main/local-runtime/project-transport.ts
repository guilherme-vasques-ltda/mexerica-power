// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import type { SocketLike } from './tunnel-streams.ts'

const META = 'ai.mexerica/projectMemory'
const MAX_WAIT_MS = 1_500
const MAX_CONTEXT = 5_300

export type ProjectMemoryReader = {
  userId: () => string | null | undefined
  read: (input: {
    userId: string
    teamId: string
    sessionId: string
    path: string
    query: string
  }) => Promise<string | undefined>
}

type Prompt = {
  jsonrpc?: unknown
  id?: unknown
  method?: unknown
  params?: {
    prompt?: { type?: unknown; text?: unknown }[]
    sessionId?: unknown
    _meta?: {
      [META]?: {
        userId?: unknown
        teamId?: unknown
        sessionId?: unknown
        typedLength?: unknown
        expiresAt?: unknown
      }
      'dev.openab/sessionMeta'?: { 'dev.openab/workingDir'?: unknown }
    }
  }
}

/** ACP adapters can echo user prompts. The app already owns the original message. */
export function promptEcho(data: string) {
  if (!data.includes('user_message_chunk')) return false
  try {
    const frame = JSON.parse(data) as {
      method?: unknown
      params?: { update?: { sessionUpdate?: unknown } }
    }

    return (
      frame.method === 'session/update' &&
      frame.params?.update?.sessionUpdate === 'user_message_chunk'
    )
  } catch {
    return false
  }
}

function extract(data: string) {
  if (!data.includes(META)) return
  let frame: Prompt | null

  try {
    frame = JSON.parse(data) as Prompt | null
  } catch {
    return
  }
  if (!frame) return
  const meta = frame.params?._meta

  if (!meta || typeof meta !== 'object' || !Object.hasOwn(meta, META)) return
  const grant = meta[META]

  // Consumed on this computer only. Never persist in OpenAB's session metadata.
  Reflect.deleteProperty(meta, META)

  return { frame, grant, plain: JSON.stringify(frame) }
}

function valid(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function promptInput(frame: Prompt, typedLength: unknown) {
  const params = frame.params

  if (
    frame.jsonrpc !== '2.0' ||
    frame.method !== 'session/prompt' ||
    typeof frame.id !== 'number' ||
    !valid(params?.sessionId) ||
    !Array.isArray(params.prompt)
  )
    return
  const path = params._meta?.['dev.openab/sessionMeta']?.['dev.openab/workingDir']
  const last = params.prompt.at(-1)

  if (
    !valid(path) ||
    last?.type !== 'text' ||
    !valid(last.text) ||
    typeof typedLength !== 'number' ||
    !Number.isSafeInteger(typedLength) ||
    typedLength < 1 ||
    typedLength > last.text.length ||
    (typedLength < last.text.length && !last.text.startsWith('\n\n', typedLength)) ||
    last.text.trimStart().startsWith('/')
  )
    return

  return { path, query: last.text.slice(0, typedLength), prompt: params.prompt }
}

async function lookup(
  reader: ProjectMemoryReader,
  input: Parameters<ProjectMemoryReader['read']>[0],
) {
  try {
    return await reader.read(input)
  } catch {
    // A project is optional. Never surface storage errors or local file names.
    return
  }
}

/**
 * A transport multiplexes sessions. Never make a cancel, steering message or
 * another session wait for local files. Flush the original prompt in order
 * and ignore a late read when any subsequent frame arrives.
 */
export function projectTransport(
  runtime: SocketLike,
  current: () => boolean,
  reader?: ProjectMemoryReader,
) {
  // Multiplexed transport. Never retain project content or paths. Wait for a
  // completed prompt before suppressing the next copy, so errors can retry.
  const receipts = new Map<number, { key: string; digest: string }>()
  const sent = new Map<string, { digest: string; at: number }>()
  const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
  const acknowledge = (data: string) => {
    if (!receipts.size || !data.includes('"id"')) return
    try {
      const response = JSON.parse(data) as {
        id?: unknown
        jsonrpc?: unknown
        method?: unknown
        error?: unknown
        result?: { stopReason?: unknown }
      } | null

      if (typeof response?.id !== 'number') return
      const entry = receipts.get(response.id)

      if (!entry || response.jsonrpc !== '2.0' || response.method) return
      receipts.delete(response.id)
      if (response.error || response.result?.stopReason !== 'end_turn') return
      if (sent.size >= 128) sent.delete(sent.keys().next().value ?? '')
      sent.set(entry.key, { digest: entry.digest, at: Date.now() })
    } catch {
      /* Invalid frames remain the transport's responsibility. */
    }
  }
  let pending: ((text?: string) => void) | undefined
  const live = () => current() && runtime.readyState === 1

  const send = (data: string) => {
    pending?.()
    if (!live()) return
    const request = extract(data)

    if (!request) return runtime.send(data)
    const { frame, grant, plain } = request
    const { userId, sessionId, teamId, expiresAt } = grant ?? {}
    const input = promptInput(frame, grant?.typedLength)

    if (
      !reader ||
      !input ||
      !valid(userId) ||
      !valid(sessionId) ||
      !valid(teamId) ||
      typeof expiresAt !== 'number' ||
      expiresAt <= Date.now() ||
      expiresAt > Date.now() + 15_000 ||
      reader.userId() !== userId
    )
      return runtime.send(plain)
    const { path, query, prompt } = input
    const finish = (text?: string) => {
      if (pending !== finish) return
      pending = undefined
      clearTimeout(timer)
      if (!live()) return
      try {
        if (
          valid(text) &&
          text.length <= MAX_CONTEXT &&
          Date.now() < expiresAt &&
          reader.userId() === userId
        ) {
          const key = hash([userId, teamId, sessionId, frame.params?.sessionId, path])
          const digest = hash(text)
          const previous = sent.get(key)

          if (previous?.digest === digest && Date.now() - previous.at < 300_000)
            return runtime.send(plain)
          if (receipts.size >= 128) receipts.delete(receipts.keys().next().value ?? 0)
          if (typeof frame.id === 'number') receipts.set(frame.id, { key, digest })
          prompt.unshift({ type: 'text', text })
          runtime.send(JSON.stringify(frame))
        } else runtime.send(plain)
      } catch {
        runtime.close()
      }
    }
    const timer = setTimeout(finish, MAX_WAIT_MS)

    pending = finish
    void lookup(reader, { userId, teamId, path, sessionId, query }).then(finish)
  }

  return Object.assign(send, { acknowledge })
}
