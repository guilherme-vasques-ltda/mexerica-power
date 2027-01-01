// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db/shared'
import { takeTurnQueue } from '@/lib/agent/pending-queue'
import { undelivered } from '@/mexerica/queue-delivery/deliver'
import { pauseOfNote } from '@/mexerica/turn-pause/actor'
import { pauseGate } from '@/mexerica/turn-pause/admission'

import type { PendingUserMessage } from '@/lib/agent/pending-messages'

/**
 * What counts as the owner's own typed request. Authority comes only from what the server itself
 * authenticated: a send from a signed-in app, typed or said in a live call, by the conversation's
 * owner, alone in its turn. A message that reached the conversation any other way (sent through MCP,
 * typed and left in the queue) is stored as the person's, but is never that: joined to a typed send
 * it takes the turn's stamp away, and it never counts as the owner writing again.
 */

type Typed = { ownerTypedAt?: Date }
type ActiveTurn = { sessionId: string; teamId: string; turnKey: string }

const activeTurn = ({ sessionId, teamId, turnKey }: ActiveTurn) => ({
  sessionId,
  teamId,
  'claudeCodePreviewContext.activeTurnKey': turnKey,
})

export async function revokeTypedTurn(turn: ActiveTurn): Promise<boolean> {
  const { matchedCount } = await agentConversations().updateOne(activeTurn(turn), {
    $unset: {
      'claudeCodePreviewContext.ownerRequestId': '',
      'claudeCodePreviewContext.directTurnNonce': '',
    },
    $set: { 'claudeCodePreviewContext.unsignedText': true },
  })

  return matchedCount === 1
}

/**
 * Settles a turn once its queue was taken, before the runtime gets a prompt. A turn that took
 * anything from the queue is not only what its owner typed: it loses the stamp of the owner's own
 * request. A turn that kept the stamp records that the owner wrote, now.
 */
export async function settleOwnerRequest(turn: ActiveTurn, joined: number, now = new Date()) {
  if (joined > 0) await revokeTypedTurn(turn)
  else
    await agentConversations().updateOne(
      { ...activeTurn(turn), 'claudeCodePreviewContext.ownerRequestId': { $exists: true } },
      [
        {
          $set: {
            ownerTypedAt: now,
            pluginReadAt: { $cond: [{ $lt: ['$pluginReadAt', now] }, '$$REMOVE', '$pluginReadAt'] },
          },
        },
      ],
    )
}

/** Whether the owner typed a request of their own in this conversation after `at`. */
export async function ownerTypedSince(sessionId: string, at: Date): Promise<boolean> {
  const doc = (await agentConversations().findOne(
    { sessionId },
    { projection: { ownerTypedAt: 1 } },
  )) as Typed | null

  return doc?.ownerTypedAt instanceof Date && doc.ownerTypedAt > at
}

/**
 * Text put into a running turn by anything but the owner's signed-in app (a token without an app
 * session) is not typed by the owner: the turn it joins loses the stamp before it gets the text, and
 * keeps on record that it did. New posts of `chatId`, which the turn already answers, need no such
 * record: who wrote each one is read from the chat itself.
 */
export async function insertedUnsigned(sessionId: string, chatId?: string) {
  let conversations

  try {
    conversations = agentConversations()
  } catch {
    // No database yet: no turn holds a stamp either.
    return
  }
  await conversations.updateOne(
    { sessionId },
    {
      $unset: {
        'claudeCodePreviewContext.ownerRequestId': '',
        'claudeCodePreviewContext.directTurnNonce': '',
      },
      ...(chatId ? {} : { $set: { 'claudeCodePreviewContext.unsignedText': true } }),
    },
  )
}

type Request = { get: (key: 'sessionId' | 'cliToken' | 'agentRun') => unknown }

/** Whether a request comes from a signed-in app, not from a CLI token, an agent token or a run. */
export const fromSignedInApp = (c: Request) =>
  Boolean(c.get('sessionId')) && !c.get('cliToken') && !c.get('agentRun')

/**
 * The proof a waiting send carries that it came from a signed-in app: recorded by the server when
 * the send is taken, never read from the client. A waiting message without it (one queued before
 * this proof existed, or sent with a token) is of uncertain origin.
 */
export const withSessionProof = <T extends object>(
  c: Request,
  context: T,
): T & { signedIn?: true } => (fromSignedInApp(c) ? { ...context, signedIn: true } : context)

/**
 * Whether text going into a running turn leaves its stamp in place: typed now in the signed-in app
 * and, when it is a waiting message pushed in, one that carries its own proof.
 */
export const keepsOwnerRequest = (c: Request, waiting: { chat?: { signedIn?: true } } | null) =>
  fromSignedInApp(c) && (!waiting || waiting.chat?.signedIn === true)

type Turn = {
  userId: string
  sessionId: string
  actorUserId?: string
  signedIn?: boolean
  humanTurn?: boolean
  resume?: unknown
  origin?: string
  channelTurn?: boolean
  isolatedAutomation?: boolean
  run?: { channelWoken?: boolean }
  endpoint?: { provider?: string }
  messages?: readonly { id: string }[]
}

/** A send the server authenticated as typed by the conversation's owner in a signed-in app. */
export const typedByOwner = (turn: Turn) =>
  turn.signedIn === true &&
  turn.humanTurn === true &&
  !turn.resume &&
  turn.origin === 'user' &&
  (turn.actorUserId ?? turn.userId) === turn.userId

/**
 * What a starting turn takes from the queue. The owner's typed request takes nothing: what waits
 * there came in another way (a live call, MCP) and runs after it, in arrival order, as a turn of
 * its own that the queue starts when this one ends. So the typed request keeps its stamp, and
 * nothing that waited is lost or answered twice. A chat's wake of the built-in AI, or the Continue
 * of one that paused, takes nothing either: only alone may it answer there. Any other turn folds its sender's messages in.
 */
export async function turnQueue(turn: Turn, actorUserId: string): Promise<PendingUserMessage[]> {
  const wake = turn.run?.channelWoken || pauseOfNote(turn.messages?.at(-1)?.id ?? '') !== null
  const engineWake = wake && turn.endpoint?.provider === 'mexerica-engine'

  if (turn.isolatedAutomation || typedByOwner(turn) || engineWake) return []
  const paused = await pauseGate(turn.sessionId)

  return undelivered(
    turn,
    await takeTurnQueue(turn.userId, turn.sessionId, actorUserId, turn.channelTurn, paused?.admits),
  )
}
