import { randomUUID } from 'node:crypto'

import { unavailable } from './bindings.ts'
import { fields } from './chat-tools.ts'
import { chatTurn, toollessTurn } from './chat-turn.ts'
import { earlyTurn } from './early-turn.ts'
import { MessagesActionError } from './messages-action-error.ts'
import { responsesAttachmentMeta } from './responses-attachment-host.ts'

import type { Runtime } from './chat-turn.ts'
import type { EngineHost } from './host.ts'
import type { ModelCallUsage } from './responses-turn-usage.ts'

type Fields = Record<string, unknown>
export type Session = {
  id: string
  scope: string
  model?: string
  /** Opened to write one answer: no actions, no credential, no saved history. */
  toolless?: boolean
  decision?: string
  owner?: symbol
  epoch: string
  revision: number
  active?: ReturnType<typeof chatTurn> | ReturnType<typeof toollessTurn>
  /** A session without actions gets its process ready as it opens. */
  early?: ReturnType<typeof earlyTurn>
  lastOutcome?: { result: { stopReason: string } } | { error: { message: string } }
}

export function startSession(id: string, scope: string): Session {
  return { id, scope, epoch: randomUUID(), revision: 0 }
}

export function idleNativeSession(
  sessions: ReadonlyMap<string, Session>,
  scope: string,
  model: string,
  allowActive = false,
) {
  const matches = [...sessions.values()].filter(
    (session) =>
      session.scope === scope && session.model === model && session.owner && !session.toolless,
  )
  const session = matches.at(0)

  if (!session || matches.length !== 1 || (!allowActive && session.active)) return
  const { revision, owner } = session

  return {
    conversation: session.id,
    sessionEpoch: session.epoch,
    check: () => {
      if (
        sessions.get(session.id) !== session ||
        session.owner !== owner ||
        session.model !== model ||
        (!allowActive && (session.revision !== revision || session.active))
      )
        throw unavailable()
    },
  }
}

export function snapshot(session: Session) {
  const busy = Boolean(session.active)

  return {
    sessionId: session.id,
    schemaVersion: 2,
    state: busy ? 'active' : 'idle',
    phase: busy ? 'working' : 'idle',
    label: busy ? 'Working…' : 'Ready',
    actions: { send: !busy, cancel: busy, steer: false, reply: false },
    epoch: session.epoch,
    revision: session.revision,
    tools: [],
    requests: [],
    lastOutcome: session.lastOutcome,
  }
}

/** Starts what the one answer of a session without actions will need; its prompt says why it cannot. */
export function warm(
  host: EngineHost,
  instanceId: string,
  runtime: Runtime,
  session: Session,
  meta: Fields,
) {
  try {
    const { request, decision } = toollessTurn(runtime, session, {
      _meta: { 'dev.openab/sessionMeta': meta },
      prompt: [{ type: 'text', text: '' }],
    })

    session.decision = decision
    if (decision) return
    session.early = earlyTurn(host, instanceId, { ...request, text: () => {} })
  } catch {
    session.early = undefined
  }
}

type Request = {
  host: EngineHost
  instanceId: string
  runtime: Runtime
  session: Session
  requestId: number
  params: Fields
  notify: (method: string, params: Fields) => void
}

export async function prompt({
  host,
  instanceId,
  runtime,
  session,
  requestId,
  params,
  notify,
}: Request) {
  if (session.active) throw unavailable()
  const turn = session.toolless
    ? toollessTurn(runtime, session, params)
    : chatTurn(runtime, instanceId, session, params)

  if (session.toolless && session.decision !== ('decision' in turn ? turn.decision : undefined))
    throw unavailable()
  const sessionId = session.id
  const send = (update: Fields) => notify('session/update', { sessionId, update })
  const pushState = () => {
    session.revision++
    send({ sessionUpdate: 'runtime_state', snapshot: snapshot(session) })
  }
  const text = (part: string) => {
    send({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: part } })
  }

  const finish = (stopReason: string) => {
    const result = { stopReason }

    session.lastOutcome = { result }

    return result
  }

  const { early } = session

  session.early = undefined
  session.active = turn
  session.lastOutcome = undefined
  const modelCalls: ModelCallUsage[] = []
  let usage: Fields | undefined
  let stopReason = 'error'

  try {
    if (fields(params._meta)['ai.nuphos/acknowledgePrompt'] === true)
      notify('_openab/session/prompt_accepted', { sessionId, requestId })
    pushState()
    const request = {
      ...turn.request,
      text,
      onModelCall: (call: ModelCallUsage) => {
        modelCalls.push(call)
      },
    }

    if ('decision' in turn && turn.decision) {
      early?.cancel()
      const result = await runtime.classify({
        id: turn.decision,
        prompt: turn.request.prompt,
        instructions: turn.request.systemPrompt,
        signal: turn.request.signal,
      })

      if (turn.request.signal.aborted) return finish('cancelled')
      text(String(result))

      return finish('end_turn')
    }
    const ended = await (early ? early.finish(request) : host.turn(instanceId, request))
    const { coverage } = ended

    usage = ended.usage
    stopReason = ended.cut ? 'max_tokens' : 'end_turn'
    const result = finish(stopReason)

    return coverage
      ? { ...result, _meta: { [responsesAttachmentMeta]: { version: 1, coverage } } }
      : result
  } catch (error) {
    if (turn.request.signal.aborted) {
      stopReason = 'cancelled'

      return finish(stopReason)
    }
    if (error instanceof MessagesActionError) {
      session.lastOutcome = { error: { message: error.message } }
      throw error
    }
    session.lastOutcome = { error: { message: 'Request failed' } }
    throw unavailable()
  } finally {
    turn.cancel()
    if (session.active === turn) session.active = undefined
    if (usage || modelCalls.length)
      send({
        sessionUpdate: 'turn_usage',
        usage: { ...usage, ...(modelCalls.length > 0 && { modelCalls }) },
        stopReason,
      })
    pushState()
  }
}
export function control(method: string, session: Session | undefined, params: Fields) {
  switch (method) {
    case '_openab/session/requests':
      if (params.operation === 'list') return { waits: [] }
      if (params.operation === 'read') return { wait: null, decision: null }
      break
    case '_openab/session/credentials':
      if (!session?.active) throw unavailable()
      session.active.refresh(params.expected, params.credentials)

      return {}
  }
  throw unavailable()
}
