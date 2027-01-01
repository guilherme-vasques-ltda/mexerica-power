/*
 * The permission to spend IA do Mexerica: a token of its own, minted for one agent turn and handed
 * to the runtime beside the conversation token. It names the turn and a nonce of the execution
 * running it, so it works only while the conversation still holds both, and for 3 minutes at most
 * unless the running turn renews it; and its audience keeps it apart from every other token:
 * the conversation token is never accepted here, and this one is never accepted anywhere else.
 */
import { randomBytes, randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { chatRoutes } from '@/config/mexerica-ai-gateway'
import { isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { verifyAgentForActor } from '@/lib/agents/identity'
import { signClaims, signedPayload } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { teams } from '@/lib/identity/shared'
import { signInternalToken } from '@/lib/internal-token'
import { isTokenRevoked } from '@/lib/internal-token/revocation'

import { mexericaAiAllowed } from './ai-gateway-account'

import type { AiCaller } from './ai-gateway'
import type { MexericaAiRoute } from '@/config/mexerica-ai-gateway'
import type { Collection } from 'mongodb'

/** The runtime credential that carries the turn's token; OpenAB writes it to the turn's folder. */
export const MEXERICA_AI_TOKEN_ENV = 'MEXERICA_AI_TOKEN'
/** The route names a cloud runtime lists for OpenCode, comma-separated, beside the token. */
export const MEXERICA_AI_MODELS_ENV = 'MEXERICA_AI_MODELS'
/** Which of those take an image, so the agent sends one instead of leaving it out. */
export const MEXERICA_AI_IMAGE_MODELS_ENV = 'MEXERICA_AI_IMAGE_MODELS'

const AUDIENCE = 'mexerica-ai-turn'
// Renewed every minute while the feature is on (`turn-credential-renewal.ts`): a turn whose cleanup
// failed leaves a token that lapses on its own within 3 minutes.
const TTL_SEC = 3 * 60

export type MexericaAiTurnClaims = {
  aud: typeof AUDIENCE
  /** Who the turn acts as: the conversation token's actor. */
  sub: string
  /** The conversation's owner. */
  own: string
  sid: string
  tid: string
  /** The turn key the execution recorded. */
  trn: string
  /** The execution's own nonce, recorded beside it: a turn key can repeat, this cannot. */
  non: string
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
  /** The key this execution recorded as the conversation's active turn. */
  turnKey?: string
  /** The nonce this execution recorded beside it when it began. */
  nonce?: string
}

/**
 * The nonce sits inside the turn context, so the write that activates a turn, which replaces that
 * whole context, drops an earlier execution's nonce in the same operation.
 */
type MexericaAiContext = { claudeCodePreviewContext?: { mexericaAiNonce?: string } }

const NONCE = 'claudeCodePreviewContext.mexericaAiNonce'

const conversations = () => agentConversations() as unknown as Collection

/** Who pays for a turn: a Bot's owner always, else whoever sent it, else the owner. */
const payerOf = (turn: { actor: string; owner: string; human?: boolean; bot: boolean }) =>
  turn.human && !turn.bot ? turn.actor : turn.owner

/**
 * Whether the payer of this turn has a right to IA do Mexerica. Without one nothing is offered, so
 * a cloud computer's OpenCode stays on the person's own AI instead of starting on a refused model.
 */
export async function mayStartMexericaAiTurn(
  turn: Pick<MexericaAiTurn, 'sessionId' | 'actorUserId' | 'ownerUserId' | 'humanTurn'>,
  enabled = config.mexericaAiGateway.enabled,
  allowed = mexericaAiAllowed(config.mexericaAiGateway.allowedUsers),
): Promise<boolean> {
  if (!enabled) return false
  const { sessionId, actorUserId: actor, ownerUserId: owner, humanTurn: human } = turn
  const conversation = await agentConversations().findOne(
    { sessionId, userId: owner },
    { projection: { _id: 0, kind: 1, avatar: 1 } },
  )

  return (
    conversation !== null && allowed(payerOf({ actor, owner, human, bot: isBot(conversation) }))
  )
}

/**
 * Called by an execution after it made `turnKey` the conversation's active turn: records a fresh
 * nonce of its own in that turn's context and returns it, or nothing when the key is no longer
 * the active one or another execution already recorded its nonce there. A turn key can repeat (it
 * comes from the request's correlation id); the nonce cannot, so a later execution under the same
 * key never revives an earlier execution's token.
 */
export async function beginMexericaAiTurn(
  sessionId: string,
  ownerUserId: string,
  turnKey: string,
  enabled = config.mexericaAiGateway.enabled,
): Promise<string | undefined> {
  if (!enabled) return undefined
  const nonce = randomBytes(32).toString('base64url')
  const begun = await conversations()
    .updateOne(
      {
        sessionId,
        userId: ownerUserId,
        'claudeCodePreviewContext.activeTurnKey': turnKey,
        [NONCE]: { $exists: false },
      },
      { $set: { [NONCE]: nonce } },
    )
    .catch(() => null)

  return begun?.modifiedCount === 1 ? nonce : undefined
}

/**
 * A short-lived token for the execution's own turn key and nonce, minted when the turn starts and
 * again at each credential renewal; null when the conversation no longer holds both, so a late
 * renewal never moves to another execution. Nothing is ever read from the conversation to sign.
 */
export async function mintMexericaAiTurnToken(turn: MexericaAiTurn): Promise<string | null> {
  const { turnKey, nonce } = turn

  if (!turnKey || !nonce) return null
  const held = await conversations().countDocuments({
    sessionId: turn.sessionId,
    userId: turn.ownerUserId,
    'claudeCodePreviewContext.activeTurnKey': turnKey,
    [NONCE]: nonce,
  })

  if (held !== 1) return null
  const now = Math.floor(Date.now() / 1000)
  const claims: MexericaAiTurnClaims = {
    aud: AUDIENCE,
    sub: turn.actorUserId,
    own: turn.ownerUserId,
    sid: turn.sessionId,
    tid: turn.teamId,
    trn: turnKey,
    non: nonce,
    ...(turn.humanTurn ? { hum: true as const } : {}),
    jti: randomUUID(),
    iat: now,
    exp: now + TTL_SEC,
  }

  return (await signInternalToken(claims)) ?? signClaims(claims)
}

/** The route names a runtime offers, which its agent reads when it starts. */
export const offeredModels = (chats: readonly MexericaAiRoute[]) => ({
  [MEXERICA_AI_MODELS_ENV]: chats.map((r) => r.id).join(','),
  [MEXERICA_AI_IMAGE_MODELS_ENV]: chats.flatMap((r) => (r.images ? [r.id] : [])).join(','),
})

/** The runtime env of a turn, with its IA do Mexerica token and route names when it is on. */
export async function withMexericaAiTurn<T extends { runtimeEnv?: Record<string, string> }>(
  access: T,
  turn: MexericaAiTurn,
  enabled = config.mexericaAiGateway.enabled,
  routes: readonly MexericaAiRoute[] = config.mexericaAiGateway.routes,
): Promise<T> {
  const chats = chatRoutes(routes)

  if (!enabled || !access.runtimeEnv || (routes.length && !chats.length)) return access
  const token = await mintMexericaAiTurnToken(turn).catch(() => null)

  return token
    ? {
        ...access,
        runtimeEnv: {
          ...access.runtimeEnv,
          [MEXERICA_AI_TOKEN_ENV]: token,
          ...offeredModels(chats),
        },
      }
    : access
}

const text = (value: unknown) => typeof value === 'string' && value.length > 0

/** Claims when the token is an unexpired IA do Mexerica turn token this backend signed. */
export function verifyMexericaAiTurnToken(token: string): MexericaAiTurnClaims | null {
  const claims = signedPayload(token)

  if (claims?.aud !== AUDIENCE) return null
  if (!['sub', 'own', 'sid', 'tid', 'trn', 'non', 'jti'].every((key) => text(claims[key])))
    return null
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
    {
      projection: {
        _id: 0,
        teamId: 1,
        kind: 1,
        avatar: 1,
        claudeCodePreviewContext: 1,
      },
    },
  )
  const nonce = (conversation as MexericaAiContext | null)?.claudeCodePreviewContext
    ?.mexericaAiNonce

  if (
    !conversation ||
    conversation.teamId !== claims.tid ||
    conversation.claudeCodePreviewContext?.activeTurnKey !== claims.trn ||
    nonce !== claims.non
  ) {
    throw refuse()
  }
  const bot = isBot(conversation)
  const actor = claims.sub
  const payer = payerOf({ actor, owner: claims.own, human: claims.hum, bot })
  const allowed =
    (bot || (await verifyAgentForActor(actor, claims.own, claims.sid))) &&
    (await getTeamMembership(actor, claims.tid)) &&
    (payer === actor || (await getTeamMembership(payer, claims.tid)))

  if (!allowed) throw refuse()

  return {
    userId: payer,
    teamId: claims.tid,
    plan: await teamPlan(claims.tid),
    actorUserId: actor,
    ...(bot ? { botId: claims.sid } : {}),
  }
}
