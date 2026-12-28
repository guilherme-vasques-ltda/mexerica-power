import { logError } from '@/lib/observability'
import type { BotToolDeps } from './reply-send'
import type { WhatsappNumber } from './numbers'
import type { ReplyTarget } from './inbox-reply'
import type { SentReply } from './inbox-sent'
import type { ReplyFile, StagedFile } from './reply-media'

/** Codes the bridge answers before anything left the phone. */
const NOT_SENT = new Set([
  'bridge_unavailable',
  'not_connected',
  'bad_request',
  'stale_generation',
  'unknown_method',
  'host_offline',
  'unknown_chat',
  'not_started',
  'stale',
  'busy',
  'download_failed',
  'cancelled',
  'media_gone',
])

export const NOTHING_SENT = {
  status: 'unavailable',
  note: 'The message could not be sent; nothing went out.',
}

export async function send(
  deps: BotToolDeps,
  number: WhatsappNumber,
  target: ReplyTarget,
  text: string,
  file?: ReplyFile & Pick<StagedFile, 'token'>,
  verify?: () => Promise<boolean>,
) {
  const said = { text, ...(file ? { media: { type: file.type, seconds: 0 } } : {}) }
  let id: string | undefined

  try {
    const sent = (await deps.send(
      {
        account: number.botId,
        generation: number.generation,
        to: target.chat,
        ...(target.chatKey ? { chatKey: target.chatKey } : {}),
        text,
        ...(file ? { file } : {}),
        ...(target.quote ? { quote: target.quote } : {}),
      },
      verify,
    )) as { id?: unknown } | null

    id = typeof sent?.id === 'string' && sent.id ? sent.id : undefined
  } catch (error) {
    if (NOT_SENT.has(String((error as { code?: unknown })?.code))) return NOTHING_SENT
    await keepReply(deps, number, target, said)

    return {
      status: 'delivery_unknown',
      note: 'It is not known whether the message went out. Do not send it again; check the chat later.',
    }
  }
  await keepReply(deps, number, target, said, id)

  return { status: id ? 'sent' : 'delivery_unknown' }
}

/**
 * Keeps the bot's reply in the chat it answered, under the id the bridge gave it; without one it
 * is kept marked unconfirmed. A failure here never changes what the bot is told.
 */
async function keepReply(
  deps: BotToolDeps,
  number: WhatsappNumber,
  target: ReplyTarget,
  said: Pick<SentReply, 'text' | 'media'>,
  id?: string,
) {
  await deps
    .inbox()
    ?.keepSent(number.botId, target.contactId, {
      ...(id ? { id } : {}),
      ...said,
      at: new Date(),
      stillLive: async () => {
        const live = await deps.numbers.get(number.botId)

        return live?.generation === number.generation
      },
    })
    .catch(() => {
      logError('whatsapp.reply_keep_failed', new Error('Could not save reply'))
    })
}
