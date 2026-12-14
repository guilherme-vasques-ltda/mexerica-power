import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { binding, cleanText, project, unavailable, validLimit } from './consultation'
import { currentRequest, finish, reconcile, reserveConsultation } from './consultation-store'
import { botEngineCapabilities, ENGINE } from './report'
import { signedInApp } from './workspace-authorization'

import type { Limit, Owner, Receipt, Turn } from './consultation'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Grant = {
  turn: Turn
  source: 'app' | 'voice' | 'automation'
  connection: 'server' | 'local'
  mode: 'automatic' | 'full'
  aiConsent: boolean
  delegated: boolean
  maximum: Limit
  consult: (excerpt: string, signal: AbortSignal) => Promise<{ text: string; receipt: Receipt }>
}

export type ConsultationRuntime = {
  versions: () => { replicas: number[]; executors: number[] }
  grants: (owner: Owner, signIn: string) => Promise<Grant[]>
}

type AppContext = Context<{ Variables: AuthVariables }>
const id = z.string().min(1).max(200)
const lookup = z.object({ teamId: id, version: z.literal('1') }).strict()
const target = z.object({ teamId: id, version: z.literal(1), turnId: id }).strict()
const start = target.extend({ excerpt: z.string().min(1).max(2048), consent: z.literal(true) })

function compatible(runtime?: ConsultationRuntime) {
  if (!config.mexericaEngineEnabled || !runtime) return false
  const { replicas, executors } = runtime.versions()

  return [replicas, executors].every(
    (group) => group.length > 0 && group.every((version) => version === 1),
  )
}

async function ownerOf(c: AppContext, teamId: string) {
  if (
    !signedInApp(c.var) ||
    !c.var.sessionId ||
    (await resolveVerifiedTeamId(c, teamId)) !== teamId
  )
    throw new AppError(403, 'forbidden', 'Use the signed-in app.')

  return { owner: { userId: c.var.userId, teamId }, signIn: c.var.sessionId }
}

async function eligible(runtime: ConsultationRuntime, actor: Awaited<ReturnType<typeof ownerOf>>) {
  if (!compatible(runtime) || !(await getTeamMembership(actor.owner.userId, actor.owner.teamId)))
    throw unavailable()
  const grants = await runtime.grants(actor.owner, actor.signIn)
  const unique = new Map<string, Grant>()

  if (!compatible(runtime)) throw unavailable()
  for (const grant of grants) {
    const { turn } = grant

    if (!permitted(grant, actor.owner)) continue
    const existing = unique.get(turn.sessionId)

    if (existing && binding(existing.turn) !== binding(turn)) throw unavailable()
    unique.set(turn.sessionId, grant)
  }

  return unique
}

function permitted(grant: Grant, owner: Owner) {
  const { turn } = grant
  const ref = parseLocalRuntimeId(turn.runtimeId)

  return (
    turn.userId === owner.userId &&
    turn.teamId === owner.teamId &&
    ref?.provider === ENGINE &&
    ref.userId === owner.userId &&
    grant.source === 'app' &&
    grant.connection === 'server' &&
    grant.mode === 'automatic' &&
    grant.aiConsent &&
    grant.delegated &&
    turn.connectionRevision &&
    turn.deadline > Date.now() &&
    validLimit(grant.maximum)
  )
}

async function execute(grant: Grant, excerpt: string, refresh: () => Promise<Grant | undefined>) {
  const { turn } = grant
  const controller = new AbortController()
  const expire = () => {
    controller.abort()
    void finish(turn, 'failed').catch(() => null)
  }
  const deadline = setTimeout(expire, Math.min(60000, Math.max(0, turn.deadline - Date.now())))
  const live = async () => {
    const next = await refresh()

    if (
      !next ||
      binding(next.turn) !== binding(turn) ||
      next.maximum.units !== grant.maximum.units ||
      next.maximum.tokens !== grant.maximum.tokens ||
      (await currentRequest(turn))?.item?.status !== 'running'
    )
      throw unavailable()

    return next
  }
  let poll: ReturnType<typeof setTimeout> | undefined
  const watch = () => {
    if (!controller.signal.aborted) poll = setTimeout(() => void live().then(watch, expire), 250)
  }

  try {
    const next = await live()

    controller.signal.throwIfAborted()
    watch()
    const answer = await next.consult(excerpt, controller.signal)

    await reconcile(turn, 'consultation', answer.receipt)
    const text = await cleanText(answer.text, 512)

    await live()
    controller.signal.throwIfAborted()
    await finish(turn, 'completed', text)
  } catch {
    await finish(turn, 'failed').catch(() => null)
  } finally {
    controller.abort()
    clearTimeout(deadline)
    clearTimeout(poll)
  }
}

export function consultationRoutes(runtime?: ConsultationRuntime) {
  const app = new Hono<{ Variables: AuthVariables }>()
  const capability = () => (compatible(runtime) ? { engineConsultation: 1 } : {})
  const enabled = () => {
    if (!runtime || !compatible(runtime))
      throw new AppError(404, 'not_found', 'Consultation unavailable.')

    return runtime
  }

  app.get('/consultations', async (c) => {
    const provider = enabled()
    const input = lookup.safeParse(c.req.query())

    if (!input.success) throw unavailable()
    const actor = await ownerOf(c, input.data.teamId)
    const grants = await eligible(provider, actor)
    const items = []
    const choices = []

    for (const { turn, maximum } of grants.values()) {
      const state = await currentRequest(turn)

      if (!state) continue
      if (state.item) items.push(project(turn, state))
      else if (state.remaining.units >= maximum.units && state.remaining.tokens >= maximum.tokens)
        choices.push({ sessionId: turn.sessionId, turnId: turn.turnId })
    }
    c.header('Cache-Control', 'no-store')

    return c.json({ items, eligible: choices })
  })

  async function change(c: AppContext, stop: boolean) {
    const provider = enabled()
    const input = (stop ? target : start).safeParse(await c.req.json().catch(() => null))

    if (!input.success) throw unavailable()
    const actor = await ownerOf(c, input.data.teamId)
    const sessionId = c.req.param('sessionId')

    if (!sessionId) throw unavailable()
    const refresh = async () => (await eligible(provider, actor)).get(sessionId)
    const grant = await refresh()

    if (grant?.turn.turnId !== input.data.turnId) throw unavailable()
    const { turn } = grant

    c.header('Cache-Control', 'no-store')
    if (stop) return c.json({ item: project(turn, await finish(turn, 'stopped')) })
    const excerpt = await cleanText('excerpt' in input.data ? input.data.excerpt : null, 2048)
    const state = await reserveConsultation(turn, grant.maximum)

    void execute(grant, excerpt, refresh)

    return c.json({ item: project(turn, state) })
  }
  app.post('/:sessionId/consultation', (c) => change(c, false))
  app.post('/:sessionId/consultation/stop', (c) => change(c, true))

  return { app, capability }
}

export const consultations = consultationRoutes()
export const botCapabilities = () => ({ ...botEngineCapabilities(), ...consultations.capability() })
