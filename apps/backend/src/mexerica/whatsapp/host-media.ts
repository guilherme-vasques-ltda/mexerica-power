// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
//
// Received media when the bridge lives on the bot's computer (MEP-1803): the same queue, storage
// and provider as the server's bridge, with what differs in this mode. A chat is named by its
// notice key, never its address, and a transcript's text is kept on that computer beside the
// message: this server keeps only its state.
import { AppError } from '@/lib/errors'
import { BRIDGE_MEDIA, bridgeUploadsMedia } from '@/mexerica/transcription/bridge-media'

import { inboxes } from './inbox-docs'
import { setTranscript, targetIn } from './inbox-transcript'

import type { BridgeMediaType } from '@/mexerica/transcription/bridge-media'
import type { BridgeClient, BridgeEvents } from './bridge-client'
import type { BridgeMedia } from './bridge-wire'
import type { TranscriptTarget, WriteTranscript } from './inbox-transcript'
import type { WhatsappNumber } from './numbers'

type Bridge = Pick<BridgeClient, 'request' | 'features'>
type Received = BridgeEvents['message.received']

/** The bridge keeps a transcript beside its message; an older one is never sent any. */
export const KEEP_TRANSCRIPT_FEATURE = 'inbox.transcript'
/** Below the queue record's own life: past it, a computer still away loses the text. */
const GIVE_UP_MS = 60 * 60_000
/** The message, or its whole chat, is no longer on that computer: another try changes nothing. */
const GONE = new Set(['unknown_message', 'unknown_chat'])

export const goneThere = (error: unknown) =>
  GONE.has(String((error as { code?: unknown } | null)?.code))

/** The media a notice declares, checked: frames from that computer are not trusted. */
export function noticeMedia(value: unknown): (BridgeMedia & { type: BridgeMediaType }) | undefined {
  const media = (value ?? {}) as Partial<Record<keyof BridgeMedia, unknown>>
  const type = BRIDGE_MEDIA.find((kind) => kind === media.type)
  const count = (n: unknown) =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null
  const seconds = count(media.seconds)
  const bytes = count(media.bytes)

  return type && seconds !== null && bytes !== null
    ? { type, seconds, bytes, mimetype: '' }
    : undefined
}

/** The computer's bridge as the media code speaks to it, where `chat` is the notice key. */
export function hostMediaBridge(client: Bridge): Bridge {
  return {
    features: client.features,
    request: (method, params, timeoutMs) =>
      client.request(
        method,
        method === 'media.fetch'
          ? { ...(params as object), chatKey: (params as { chat: string }).chat }
          : params,
        timeoutMs,
      ),
  }
}

/** The media's type and file name, which the notice leaves out, read only to save the file. */
export async function describedMedia(
  bridge: Bridge,
  number: WhatsappNumber,
  event: Received,
): Promise<Received> {
  if (!event.media) return event
  const answer = (await bridge.request(
    'inbox.read',
    {
      account: number.botId,
      generation: number.generation,
      chatKey: event.chat,
      ids: [event.id],
    },
    10_000,
  )) as { items?: ({ media?: { mimetype?: unknown; name?: unknown } } | null)[] } | null
  const kept = answer?.items?.[0]?.media

  return {
    ...event,
    media: {
      ...event.media,
      mimetype: typeof kept?.mimetype === 'string' ? kept.mimetype : '',
      ...(typeof kept?.name === 'string' ? { name: kept.name } : {}),
    },
  }
}

/** The received message behind a notice key and id, or null when it is gone. */
export async function noticeTarget(
  botId: string,
  chatKey: string,
  waId: string,
): Promise<TranscriptTarget | null> {
  const inbox = await inboxes().findOne({ botId, retired: false }, { projection: { _id: 1 } })
  const target = inbox && (await targetIn(inbox._id, botId, `notice:${chatKey}`, waId))

  return target ? { ...target, chatKey } : null
}

/**
 * Writes a transcript in host mode: the text goes to the bot's computer first, then its state is
 * kept here. While that computer is away it throws, so the queue tries again; after an hour, or
 * when the message is no longer there, it ends as failed.
 */
export function hostTranscriptWriter(deps: {
  numbers: { get(botId: string): Promise<WhatsappNumber | null> }
  bridge(botId: string): Promise<Bridge | null>
  now?: () => Date
}): WriteTranscript {
  return async (target, media, { text, state, language }, options = {}) => {
    const now = (deps.now ?? (() => new Date()))()
    const keep = async (value: string | null) => {
      const number = await deps.numbers.get(target.botId)
      const bridge = await deps.bridge(target.botId)

      if (!number || !bridge) {
        throw new AppError(503, 'bridge_unavailable', 'The bot computer is away')
      }
      await bridge.request('inbox.keepTranscript', {
        account: target.botId,
        generation: number.generation,
        chatKey: target.chatKey,
        id: target.waId,
        text: value,
      })
    }
    const late = now.getTime() - (options.since ?? now).getTime() > GIVE_UP_MS
    let ended = state

    if (text !== undefined) {
      await keep(text).catch((error: unknown) => {
        if (!late && !goneThere(error)) throw error
        ended = 'failed'
      })
    } else if (state === 'off') {
      await keep(null).catch(async (error: unknown) => {
        // With the computer away, it is told when it is back (HostWhatsappService.tidy).
        if (target.chatKey && !goneThere(error))
          await inboxes().updateOne(
            { _id: target.inboxId },
            { $addToSet: { forgottenTranscripts: { chatKey: target.chatKey, waId: target.waId } } },
          )
      })
    }

    return setTranscript(
      target,
      media,
      { state: ended, ...(language && ended === state ? { language } : {}), at: now },
      options,
    )
  }
}

/** Whether media may be transcribed: a computer that is away gets the choice when it is back. */
export const hostTranscribes = (bridge: Bridge | null) =>
  bridge === null || (bridgeUploadsMedia(bridge) && bridge.features.has(KEEP_TRANSCRIPT_FEATURE))
