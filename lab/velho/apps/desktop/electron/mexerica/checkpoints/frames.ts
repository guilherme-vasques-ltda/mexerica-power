// The frames of an agent's transport a round needs (MEP-1305): a prompt naming its round, any
// other prompt of a session and a reply. Anything else is never parsed.
import { isTurnMeta, TURN_META } from '../../../shared/mexerica/turn-undo.ts'

type PromptFrame = {
  jsonrpc?: unknown
  id?: unknown
  method?: unknown
  params?: {
    sessionId?: unknown
    _meta?: Record<string, unknown> & {
      'dev.openab/sessionMeta'?: { 'dev.openab/workingDir'?: unknown }
    }
  }
}

const parse = <T>(data: string): T | undefined => {
  try {
    return JSON.parse(data) as T
  } catch {
    return undefined
  }
}

/** Reads a prompt naming its round, and gives back the frame without that key. */
export function roundOf(data: string) {
  if (!data.includes(TURN_META)) return
  const frame = parse<PromptFrame>(data)
  const meta = frame?.params?._meta

  if (!frame || !meta || typeof meta !== 'object' || !Object.hasOwn(meta, TURN_META)) return
  const turn = meta[TURN_META]

  // Kept on this computer. The agent never sees it.
  Reflect.deleteProperty(meta, TURN_META)
  const plain = JSON.stringify(frame)
  const sessionId = frame.params?.sessionId
  const workingDir = meta['dev.openab/sessionMeta']?.['dev.openab/workingDir']

  if (
    frame.jsonrpc !== '2.0' ||
    frame.method !== 'session/prompt' ||
    typeof frame.id !== 'number' ||
    typeof sessionId !== 'string' ||
    typeof workingDir !== 'string' ||
    !isTurnMeta(turn)
  )
    return { plain }

  return { plain, prompt: { id: frame.id, sessionId, workingDir, turn } }
}

export function promptSession(data: string) {
  if (!data.includes('"session/prompt"')) return
  const frame = parse<PromptFrame>(data)
  const sessionId = frame?.params?.sessionId

  return frame?.method === 'session/prompt' && typeof sessionId === 'string' ? sessionId : undefined
}

export function replyId(data: string) {
  if (!data.includes('"id"')) return
  const frame = parse<{ id?: unknown; method?: unknown; result?: unknown; error?: unknown }>(data)

  if (!frame || frame.method !== undefined || typeof frame.id !== 'number') return
  if (frame.result === undefined && frame.error === undefined) return

  return frame.id
}

/** The prompt with one text block first, for something the agent must know of this turn. */
export function withNotice(data: string, text: string) {
  const frame = parse<{ params?: { prompt?: unknown } }>(data)
  const prompt = frame?.params?.prompt

  if (!frame?.params || !Array.isArray(prompt)) return data
  frame.params.prompt = [{ type: 'text', text }, ...(prompt as unknown[])]

  return JSON.stringify(frame)
}
