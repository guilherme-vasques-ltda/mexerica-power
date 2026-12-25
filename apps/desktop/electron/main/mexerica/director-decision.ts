// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import {
  decisionScore,
  isDecisionState,
} from '../../../../../packages/skyberga/src/director-decision.ts'

import { skybergaDirectorSource } from './skyberga/entry.ts'

import type { DecisionRoute } from '../../../../../packages/skyberga/src/director-decision.ts'
import type { EngineCards } from './engine/card.ts'
import type { ImageConnections } from './image-connections.ts'

type Session = { userId: string; deviceId: string; api: string; signal: AbortSignal }
type Sources = {
  session: () => Session | null
  cards: EngineCards
  profiles: ImageConnections
  score?: typeof decisionScore
}
type Option = { id: string; route: DecisionRoute; label: string }
type Choice = Option & { revision: string | number; readKey: () => Promise<string | null> }

const openrouter = ['openrouter-gemini', 'openrouter-jev'] as const
const vercel = ['vercel-gemini', 'vercel-jev'] as const
const gemini = ['gemini'] as const
const jev = ['jev'] as const
const bySource = { gemini, byok: jev, openrouter }

// Match the saved API connection, never a user-entered label or a URL in a tunnel request.
function destination(base: string) {
  switch (base.replace(/\/$/u, '')) {
    case 'https://openrouter.ai/api/v1':
      return { label: 'OpenRouter', routes: openrouter }
    case 'https://ai-gateway.vercel.sh/v1':
      return { label: 'Vercel AI Gateway', routes: vercel }
    case 'https://generativelanguage.googleapis.com/v1beta/openai':
      return { label: 'Google', routes: gemini }
    default:
      return null
  }
}

// Listing connections never reads their secrets. The selected credential is opened by its own
// store only on a check. Names, model lists, server addresses and credential references stay here.
function choices(sources: Sources, session: Session, teamId: string) {
  const { userId, deviceId, api } = session
  const rows: Choice[] = []
  const add = (
    origin: string,
    label: string,
    routes: readonly DecisionRoute[],
    revision: string | number,
    readKey: Choice['readKey'],
  ) => {
    for (const route of routes) {
      const id = createHash('sha256')
        .update(JSON.stringify([api, userId, deviceId, teamId, origin, route]))
        .digest('hex')

      rows.push({ id, route, label, readKey, revision })
    }
  }
  const sky = skybergaDirectorSource()

  if (sky) add('skyberga', 'Skyberga', bySource[sky.source], sky.revision, sky.readKey)
  // The engine's own ready, primary profiles. Its reader checks the exact binding revision.
  for (const card of sources.profiles.list?.(userId, api) ?? []) {
    if (card.type !== 'openai-chat' || !card.engineInstanceId) continue
    const target = destination(card.baseUrl)

    if (target)
      add(
        `profile:${card.engineInstanceId}`,
        target.label,
        target.routes,
        card.revision,
        card.readKey,
      )
  }
  // Connections still owned by an OpenCode card, including those borrowed by the engine.
  for (const { instanceId, ref, model } of sources.cards.available?.(userId, deviceId) ?? []) {
    try {
      const binding = { kind: 'card' as const, sourceInstanceId: instanceId, ref, model }
      const card = sources.cards.resolve(userId, binding)
      const target = destination(card.baseUrl)

      if (target && card.protocol === 'openai-chat')
        add(`card:${instanceId}`, target.label, target.routes, ref, card.key)
    } catch {
      // A disconnected card must not prevent the other connections from appearing.
    }
  }

  return rows.slice(0, 256)
}

type Request = Record<string, unknown>
const fields = new Set(['method', 'op', 'teamId', 'userId', 'deviceId', 'state', 'id', 'timeoutMs'])
const noScore = { score: null }

async function respond(body: Request, sources: Sources) {
  const { teamId, op } = body
  const session = sources.session()

  if (
    !session ||
    session.signal.aborted ||
    session.userId !== body.userId ||
    session.deviceId !== body.deviceId ||
    typeof teamId !== 'string' ||
    !teamId.trim() ||
    teamId.length > 128 ||
    Object.keys(body).some((name) => !fields.has(name))
  )
    return op === 'list' ? { options: [] } : noScore

  const options = () => choices(sources, session, teamId)

  if (op === 'list')
    return { options: options().map(({ id, route, label }) => ({ id, route, label })) }

  return check(body, sources, session, options)
}

async function check(body: Request, sources: Sources, session: Session, options: () => Choice[]) {
  const { op, state, id, timeoutMs = 5000 } = body

  if (
    op !== 'check' ||
    typeof id !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(id) ||
    !isDecisionState(state) ||
    typeof timeoutMs !== 'number' ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1
  )
    return noScore

  const signal = AbortSignal.any([session.signal, AbortSignal.timeout(Math.min(timeoutMs, 5000))])
  const selected = options().find((option) => option.id === id)

  if (!selected || signal.aborted) return noScore
  const current = () => {
    const live = sources.session()

    return (
      !signal.aborted &&
      live?.signal === session.signal &&
      live.userId === session.userId &&
      live.deviceId === session.deviceId &&
      live.api === session.api &&
      options().some((row) => row.id === id && row.revision === selected.revision)
    )
  }
  const key = await selected.readKey()

  if (!key || !current()) return noScore
  const score = await (sources.score ?? decisionScore)(selected.route, state, key, signal)

  return current() ? { score } : noScore
}

export function withDirectorDecision(
  next: ((request: unknown) => Promise<unknown>) | undefined,
  sources: Sources,
) {
  return async (request: unknown) => {
    const body = request as Request | null

    if (body?.method !== 'directorDecision')
      return next?.(request) ?? Promise.reject(new Error('Instance management unavailable'))
    try {
      return { directorDecision: await respond(body, sources) }
    } catch {
      // Provider and credential errors must never travel through the instance tunnel.
      return { directorDecision: body.op === 'list' ? { options: [] } : noScore }
    }
  }
}
