// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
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
): (data: string) => void {
  let pending: ((text?: string) => void) | undefined
  const live = () => current() && runtime.readyState === 1

  return (data) => {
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
}
