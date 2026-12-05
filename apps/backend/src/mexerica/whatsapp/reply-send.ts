// What decides whether a reply may leave the bot's WhatsApp now, and the send itself.
import { policyBusy } from './policy-lock'
import { replyLimitsOf } from './reply-limits'
import { readSettings } from './settings'

import type { Inbox } from './inbox'
import type { ReplyTarget } from './inbox-reply'
import type { NumberStore, WhatsappNumber } from './numbers'
import type { ReplyLimits } from './reply-limits'
import type { PaceAnswer } from './reply-pace'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type ReplyInput = { contactId: string; text: string; inReplyTo?: string }

/** Longest wait the reply tool sits out before sending; past it, it says when to try again. */
export const MAX_REPLY_WAIT_MS = 30_000
/** WhatsApp's own text limit is larger; a bot reply never needs more. */
export const MAX_REPLY_TEXT = 4096

export type BotToolDeps = {
  ready: () => boolean
  numbers: Pick<NumberStore, 'get'>
  inbox: () => Pick<Inbox, 'contacts' | 'messages' | 'update'> | undefined
  target: (botId: string, contactId: string, inReplyTo?: string) => Promise<ReplyTarget | null>
  reserve: (
    botId: string,
    chatId: string,
    limits: ReplyLimits,
    lastIn: Date | null,
  ) => Promise<PaceAnswer>
  send: (params: {
    account: string
    generation: number
    to: string
    text: string
    quote?: NonNullable<ReplyTarget['quote']>
  }) => Promise<unknown>
  sleep?: (ms: number) => Promise<void>
}

export class Refused extends Error {}

/** This conversation's own linked number, only for the person who owns the bot. */
export async function ownNumber(
  deps: BotToolDeps,
  ctx: PreviewToolContext,
): Promise<WhatsappNumber> {
  const number = deps.ready() ? await deps.numbers.get(ctx.sessionId) : null
  const owner = ctx.conversationOwnerUserId ?? ctx.userId

  if (
    !number ||
    number.teamId !== ctx.teamId ||
    number.ownerId !== ctx.userId ||
    owner !== ctx.userId
  )
    throw new Refused('This bot has no WhatsApp number you can use here.')

  return number
}

/** Everything that decides whether this reply may go out now, read fresh on every call. */
async function allowedReply(deps: BotToolDeps, ctx: PreviewToolContext, input: ReplyInput) {
  const number = await ownNumber(deps, ctx)
  const { power, sendMode } = readSettings(number.settings)

  if (power === 'view')
    throw new Refused('The owner set this WhatsApp to view only: you may read it, not reply.')
  if (sendMode === 'ask')
    throw new Refused(
      'The owner approves each WhatsApp reply first, and that approval is not available yet. ' +
        'Nothing was sent: show the owner your reply here instead.',
    )
  const target = await deps.target(number.botId, input.contactId, input.inReplyTo)

  if (!target) throw new Refused('No such chat in this bot’s WhatsApp.')
  if (target.group && power !== 'reply-groups')
    throw new Refused('The owner lets this bot answer one-to-one chats only, not groups.')
  if (!target.marked)
    throw new Refused('Replying on its own reaches marked contacts only. Ask the owner to mark it.')

  return { number, target }
}

/** Codes the bridge answers before anything left the phone. */
const NOT_SENT = new Set([
  'bridge_unavailable',
  'not_connected',
  'bad_request',
  'stale_generation',
  'unknown_method',
])

/**
 * Sends one reply when everything allows it, read again after every wait. Pinned to the number's
 * generation at the first read, so a reply never moves to a number paired while it waited. Just
 * before the bridge it reads the number, the chat, then the number again: a change of choices or
 * contacts in between (`policyRev`), one still in progress (`policyBusy`), a newer message in
 * the chat or other limits than the pace was taken with, and nothing leaves.
 */
export async function reply(deps: BotToolDeps, ctx: PreviewToolContext, input: ReplyInput) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)))
  let generation: number | undefined
  let waited = false

  for (;;) {
    const taken = await allowedReply(deps, ctx, input)

    generation ??= taken.number.generation
    if (!usable(taken.number, generation))
      return { status: 'unavailable', note: 'The WhatsApp number is not connected right now.' }
    const { number, target } = taken
    const pace = await deps.reserve(
      number.botId,
      target.contactId,
      replyLimitsOf(number),
      target.lastIn,
    )

    if (!pace.ok && !waited && pace.waitMs <= MAX_REPLY_WAIT_MS) {
      waited = true
      await sleep(pace.waitMs)
      continue
    }
    if (!pace.ok) {
      const retryAfterSeconds = Math.ceil(pace.waitMs / 1000)

      return {
        status: 'rate_limited',
        retryAfterSeconds,
        note: `The reply pace the owner set holds this back. Nothing was sent; try again in ${retryAfterSeconds} s.`,
      }
    }
    const last = await allowedReply(deps, ctx, input)
    const now = await deps.numbers.get(number.botId)

    if (last.target.lastIn?.getTime() !== target.lastIn?.getTime())
      return {
        status: 'new_message',
        note: 'A new message arrived in this chat. Nothing was sent: read it before replying.',
      }
    if (
      !usable(last.number, generation) ||
      !now ||
      !usable(now, generation) ||
      last.target.chat !== target.chat ||
      [last.number.policyRev, now.policyRev].some((rev) => (rev ?? 0) !== (number.policyRev ?? 0))
    )
      return {
        status: 'unavailable',
        note: 'The owner changed this WhatsApp meanwhile; nothing was sent. Check again before replying.',
      }

    return send(deps, now, last.target, input.text)
  }
}

/** Connected, on the generation the reply began with, and no change of choices under way. */
const usable = (number: WhatsappNumber, generation: number) =>
  number.state === 'connected' && number.generation === generation && !policyBusy(number)

function send(deps: BotToolDeps, number: WhatsappNumber, target: ReplyTarget, text: string) {
  return deps
    .send({
      account: number.botId,
      generation: number.generation,
      to: target.chat,
      text,
      ...(target.quote ? { quote: target.quote } : {}),
    })
    .then(
      () => ({ status: 'sent' }),
      (error: unknown) =>
        NOT_SENT.has(String((error as { code?: unknown })?.code))
          ? { status: 'unavailable', note: 'The message could not be sent; nothing went out.' }
          : {
              status: 'delivery_unknown',
              note: 'It is not known whether the message went out. Do not send it again; check the chat later.',
            },
    )
}
