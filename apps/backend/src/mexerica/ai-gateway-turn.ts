/*
 * The permission to spend IA do Mexerica: a token of its own, minted for one agent turn and handed
 * to the runtime beside the conversation token. It names the turn, so it works only while that
 * turn is the conversation's active one, and its audience keeps it apart from every other token:
 * the conversation token is never accepted here, and this one is never accepted anywhere else.
 */
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { verifyAgentForActor } from '@/lib/agents/identity'
import { signClaims, signedPayload } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { teams } from '@/lib/identity/shared'
import { signInternalToken } from '@/lib/internal-token'
import { isTokenRevoked } from '@/lib/internal-token/revocation'

import type { AiCaller } from './ai-gateway'

/** The runtime credential that carries the turn's token; OpenAB writes it to the turn's folder. */
export const MEXERICA_AI_TOKEN_ENV = 'MEXERICA_AI_TOKEN'

const AUDIENCE = 'mexerica-ai-turn'
const TTL_SEC = 12 * 60 * 60

export type MexericaAiTurnClaims = {
  aud: typeof AUDIENCE
  /** Who the turn acts as: the conversation token's actor. */
  sub: string
  /** The conversation's owner. */
  own: string
  sid: string
  tid: string
  /** The turn: the conversation's active turn key when it was minted. */
  trn: string
  /** Set when `sub` sent the turn's message. */
  hum?: true
  jti: string
  iat: number
  exp: number
}

export type MexericaAiTurn = {
  sessionId: string
  teamId: string
  actorUserId: string
  ownerUserId: string
  humanTurn?: boolean
}

const activeTurnKey = async (sessionId: string, ownerUserId: string) =>
  (
    await agentConversations().findOne(
      { sessionId, userId: ownerUserId },
      { projection: { _id: 0, claudeCodePreviewContext: 1 } },
    )
  )?.claudeCodePreviewContext?.activeTurnKey

/** A token for the conversation's active turn; null when no turn is active. */
export async function mintMexericaAiTurnToken(turn: MexericaAiTurn): Promise<string | null> {
  const trn = await activeTurnKey(turn.sessionId, turn.ownerUserId)

  if (!trn) return null
  const now = Math.floor(Date.now() / 1000)
  const claims: MexericaAiTurnClaims = {
    aud: AUDIENCE,
    sub: turn.actorUserId,
    own: turn.ownerUserId,
    sid: turn.sessionId,
    tid: turn.teamId,
    trn,
    ...(turn.humanTurn ? { hum: true as const } : {}),
    jti: randomUUID(),
    iat: now,
    exp: now + TTL_SEC,
  }

  return (await signInternalToken(claims)) ?? signClaims(claims)
}

/** The runtime env of a turn, with its IA do Mexerica token when the feature is on. */
export async function withMexericaAiTurn<T extends { runtimeEnv?: Record<string, string> }>(
  access: T,
  turn: MexericaAiTurn,
  enabled = config.mexericaAiGateway.enabled,
): Promise<T> {
  if (!enabled || !access.runtimeEnv) return access
  const token = await mintMexericaAiTurnToken(turn).catch(() => null)

  return token
    ? { ...access, runtimeEnv: { ...access.runtimeEnv, [MEXERICA_AI_TOKEN_ENV]: token } }
    : access
}

const text = (value: unknown) => typeof value === 'string' && value.length > 0

/** Claims when the token is an unexpired IA do Mexerica turn token this backend signed. */
export function verifyMexericaAiTurnToken(token: string): MexericaAiTurnClaims | null {
  const claims = signedPayload(token)

  if (claims?.aud !== AUDIENCE) return null
  if (!['sub', 'own', 'sid', 'tid', 'trn', 'jti'].every((key) => text(claims[key]))) return null
  if (typeof claims.iat !== 'number' || typeof claims.exp !== 'number') return null
  if (claims.exp < Math.floor(Date.now() / 1000)) return null

  return claims as MexericaAiTurnClaims
}

async function teamPlan(teamId: string) {
  const team = await teams().findOne({ _id: new ObjectId(teamId) }, { projection: { billing: 1 } })
  const plan = team?.billing?.plan

  return typeof plan === 'string' && plan ? plan : 'none'
}

const refuse = () =>
  new AppError(403, 'mexerica_ai_turn_required', 'IA do Mexerica answers only an active agent turn')

/**
 * Who a request counts for. The turn must still be the conversation's active one, and the actor
 * the token names must belong to the conversation's team and, outside a Bot, which anyone in its
 * team may call, be able to act in that conversation, whoever pays:
 * the person who sent the turn, or the owner when nobody did (a trigger, a schedule) and always
 * for a Bot, which acts as its owner. The team and plan are the conversation's.
 */
export async function turnCaller(authorization: string | undefined): Promise<AiCaller> {
  const token = authorization?.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : ''

  if (!token) throw new AppError(401, 'unauthorized', 'Authentication required')
  const claims = verifyMexericaAiTurnToken(token)

  if (!claims) throw refuse()
  if (await isTokenRevoked(claims)) {
    throw new AppError(401, 'token_revoked', 'This turn token has been revoked')
  }
  if (![claims.sub, claims.own, claims.tid].every((id) => ObjectId.isValid(id))) throw refuse()
  const conversation = await agentConversations().findOne(
    { sessionId: claims.sid, userId: claims.own },
    { projection: { _id: 0, teamId: 1, kind: 1, avatar: 1, claudeCodePreviewContext: 1 } },
  )

  if (
    !conversation ||
    conversation.teamId !== claims.tid ||
    conversation.claudeCodePreviewContext?.activeTurnKey !== claims.trn
  ) {
    throw refuse()
  }
  const bot = isBot(conversation)
  const actor = claims.sub
  const payer = claims.hum && !bot ? actor : claims.own
  const allowed =
    (bot || (await verifyAgentForActor(actor, claims.own, claims.sid))) &&
    (await getTeamMembership(actor, claims.tid)) &&
    (payer === actor || (await getTeamMembership(payer, claims.tid)))

  if (!allowed) throw refuse()

  return { userId: payer, teamId: claims.tid, plan: await teamPlan(claims.tid) }
}
