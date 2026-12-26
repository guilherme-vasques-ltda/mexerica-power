import { send, NOTHING_SENT } from './reply-delivery'
import { groupRisk } from './group-dlp'
import { readSettings } from './settings'
import type { replyDrafts } from './reply-drafts'
// What decides whether a reply may leave the bot's WhatsApp now, and the send itself.
import { logError } from '@/lib/observability'

import { botViewOf } from './inbox-history'
import { Refused } from './refused'
import { replyLimitsOf } from './reply-limits'
import { refusal } from './reply-refusal'

import type { Inbox } from './inbox'
import type { BotView } from './inbox-history'
import type { ReplyTarget } from './inbox-reply'
import type { NumberStore, WhatsappNumber } from './numbers'
import type { ReplyLimits } from './reply-limits'
import type { ReplyFile, StagedFile } from './reply-media'
import type { PaceAnswer } from './reply-pace'
import type { Suspension } from './suspension'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type ReplyInput = { contactId: string; text: string; fileId?: string; inReplyTo?: string }

/** Longest wait the reply tool sits out before sending; past it, it says when to try again. */
export const MAX_REPLY_WAIT_MS = 30_000
/** WhatsApp's own text limit is larger; a bot reply never needs more. */
export const MAX_REPLY_TEXT = 4096

export type BotToolDeps = {
  drafts?: ReturnType<typeof replyDrafts>
  ownerLive?: (number: WhatsappNumber) => Promise<boolean>
  ready: () => boolean
  /** True while the plugin platform has this number switched off: its tools and replies stop. */
  suspended?: Suspension
  numbers: Pick<NumberStore, 'get'>
  inbox: () => Pick<Inbox, 'contacts' | 'messages' | 'update' | 'keepSent'> | undefined
  target: (
    botId: string,
    contactId: string,
    inReplyTo?: string,
    view?: BotView,
  ) => Promise<ReplyTarget | null>
  reserve: (
    botId: string,
    chatId: string,
    limits: ReplyLimits,
    lastIn: Date | null,
  ) => Promise<PaceAnswer>
  /** Forgets the pace this reply wrote, when its number was retired after it was taken. */
  forget: (botId: string, by: string) => Promise<void>
  send: (
    params: {
      account: string
      generation: number
      to: string
      chatKey?: string
      text: string
      file?: ReplyFile & Pick<StagedFile, 'token'>
      quote?: NonNullable<ReplyTarget['quote']>
    },
    verify?: () => Promise<boolean>,
  ) => Promise<unknown>
  /** One of the bot's files, ready to send; unset where WhatsApp sends text only. */
  file?: (number: WhatsappNumber, fileId: string) => Promise<ReplyFile>
  /** Brings that file to where it is sent from, without sending it; set along with `file`. */
  stage?: (number: WhatsappNumber, file: ReplyFile) => Promise<StagedFile>
  sleep?: (ms: number) => Promise<void>
}

export { Refused } from './refused'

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
  if (await deps.suspended?.(number))
    throw new Refused('WhatsApp is switched off for this bot right now.')

  return number
}

/** Everything that decides whether this reply may go out now, read fresh on every call. */
async function allowedReply(
  deps: BotToolDeps,
  ctx: PreviewToolContext,
  input: ReplyInput,
  first: boolean,
) {
  const number = await ownNumber(deps, ctx)
  const target = await deps.target(
    number.botId,
    input.contactId,
    input.inReplyTo,
    botViewOf(number),
  )
  const reason = refusal(number, target, first && Boolean(deps.drafts) && !input.fileId)

  if (reason || !target) throw new Refused(reason ?? '')

  return { number, target }
}

/**
 * Sends one reply when everything allows it, read again after every wait. Pinned to the number's
 * generation at the first read, so a reply never moves to a number paired while it waited. The
 * last word is one read of the number, after the last read of the chat and just before the
 * bridge: its generation, mode, power and reply list, and no change of choices since the pace was
 * taken (`policyRev`). A newer message in the chat also stops it. A file, whose download may take
 * minutes, is brought to the bot's computer before that last word.
 */
export async function reply(deps: BotToolDeps, ctx: PreviewToolContext, input: ReplyInput) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)))
  const file = input.fileId
    ? await deps.file?.(await ownNumber(deps, ctx), input.fileId)
    : undefined

  if (file?.type === 'audio' && input.text)
    throw new Refused('A WhatsApp audio has no caption. Send the text and the audio separately.')
  let generation: number | undefined
  let waited = false

  for (;;) {
    const taken = await allowedReply(deps, ctx, input, !waited)

    generation ??= taken.number.generation
    if (!usable(taken.number, generation))
      return { status: 'unavailable', note: 'The WhatsApp number is not connected right now.' }
    const { number, target } = taken
    const risk = target.group && (await groupRisk(input.text))

    if (risk || readSettings(number.settings).sendMode === 'ask') {
      if (risk) console.info('whatsapp.group_review', { kind: risk })
      if (waited || file || !deps.drafts) throw new Refused('This reply needs a private review.')

      return deps.drafts.propose(number, target, input.text, input.inReplyTo)
    }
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
    if (!file) return lastWord(deps, input, taken, pace.by)
    const staged = await deps.stage?.(number, file).catch(() => undefined)

    if (!staged) return NOTHING_SENT
    try {
      // The file may have gone to the trash while it was downloaded.
      await deps.file?.(number, file.fileId)

      return await lastWord(deps, input, taken, pace.by, { ...file, token: staged.token })
    } finally {
      // Sent or not, nothing of it stays there; not waited for.
      void staged.drop()
    }
  }
}

/** The last reads, and the send when they still allow it. */
async function lastWord(
  deps: BotToolDeps,
  input: ReplyInput,
  { number, target }: { number: WhatsappNumber; target: ReplyTarget },
  pacedBy?: string,
  file?: ReplyFile & Pick<StagedFile, 'token'>,
) {
  const last = await deps.target(number.botId, target.contactId, input.inReplyTo, botViewOf(number))
  const now = await deps.numbers.get(number.botId)

  // A pace left by a failed cleanup goes with the erasure's sweep; the reply still sent nothing.
  if (!now && pacedBy !== undefined)
    await deps.forget(number.botId, pacedBy).catch((error: unknown) => {
      logError('whatsapp.reply_pace_cleanup_failed', error)
    })

  if (last && last.lastIn?.getTime() !== target.lastIn?.getTime())
    return {
      status: 'new_message',
      note: 'A new message arrived in this chat. Nothing was sent: read it before replying.',
    }
  const off = now ? await deps.suspended?.(now) : false

  if (
    off ||
    !last ||
    !now ||
    !usable(now, number.generation) ||
    refusal(now, last) ||
    last.chat !== target.chat ||
    last.group !== target.group ||
    (now.policyRev ?? 0) !== (number.policyRev ?? 0)
  )
    return {
      status: 'unavailable',
      note: 'The owner changed this WhatsApp meanwhile; nothing was sent. Check again before replying.',
    }

  return send(deps, now, last, input.text, file)
}

/** Connected, on the generation the reply began with. */
const usable = (number: WhatsappNumber, generation: number) =>
  number.state === 'connected' && number.generation === generation
