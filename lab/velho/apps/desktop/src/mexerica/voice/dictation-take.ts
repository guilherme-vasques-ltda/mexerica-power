import { parseAtlasError } from '../../api/errors.ts'

import { localDictationOn } from './local-dictation.ts'
import { modelChoiceHeld, offeredModel, savedModelSelection } from './model-selection.ts'
import {
  personalDictationHeld,
  savedVoiceToText,
  voiceToTextFailure,
  voiceToTextHeld,
  voiceToTextProvider,
} from './voice-to-text.ts'

import type { VoiceReserve } from '../../../shared/mexerica/voice/voice-reserve.ts'
import type { VoiceCapabilities } from './contract.ts'
import type { SpeechToText } from './dictation-offer.ts'
import type { VoiceModelProvider } from '../../../shared/mexerica/voice/model-catalog.ts'
import type { ModelKey } from './model-selection.ts'

export type Recording = {
  filename: string
  bytes: Uint8Array
  contentType?: string
  /** How long the take was, for the person's monthly use on their own key. */
  seconds?: number
}

type Signed = { account: string; safe: boolean } | null

/** Everything a take needs from the window, so the decision is tested without one. */
export type TakeDeps<R = unknown> = {
  /** The person signed in to this window now. */
  userId: () => string | undefined
  /** `<user>@<server>` for a person here, or null. */
  account: (userId: string) => string | null
  /** The account the main process sends under, read when the window was opened. */
  signed: Promise<Signed> | null
  offer: (userId: string) => Promise<{
    voice: VoiceCapabilities | null
    keys: ModelKey[] | undefined
    unknown: boolean
  }>
  storage?: Pick<Storage, 'getItem'>
  /** Nuphos' own dictation request, unchanged, with no one signed in to this window. */
  nuphos: (teamId: string, file: Recording, prompt?: string) => Promise<R>
  /** Nuphos' own dictation request on plain HTTP, refused unless `account` is still signed in. */
  nuphosAs: (account: string, teamId: string, file: Recording, prompt?: string) => Promise<R>
  provider: (
    account: string,
    provider: VoiceModelProvider,
    file: Recording,
    prompt?: string,
    reserveRevision?: string,
    hintsVersion?: 1,
    model?: string,
  ) => Promise<R>
  reserve?: (
    userId: string,
    offer: VoiceReserve,
    primary: SpeechToText,
  ) => Promise<{ revision: string; provider: string } | undefined>
  reserveUsed?: (provider: string) => void
  server: (account: string, teamId: string, file: Recording, prompt?: string) => Promise<R>
  /** Dictation made by this computer, from the same WAV, with nothing sent anywhere. */
  local: (wav: Recording) => Promise<R>
  /** The take as the WAV Muse reads (mono, 16-bit, 24 kHz), made on this computer. */
  toWav: (file: Recording) => Promise<Recording>
}

const coded = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: '', code })}`)

/** A failure the person can act on, in their language, shown like a server error. */
function explained(err: unknown, voice: VoiceCapabilities | null): unknown {
  const { code: details } = parseAtlasError(err)
  const text = voiceToTextFailure(details, voice)

  return text
    ? new Error(
        `__ATLAS_API_ERROR__${JSON.stringify({ message: text, code: 'voice_to_text', details })}`,
      )
    : err
}

/** Thrown instead of sending when the take was discarded while its route was being decided. */
export class TakeDiscarded extends Error {
  constructor() {
    super('The take was discarded')
  }
}

/**
 * Sends one take where the person's pick says, or refuses. With no team (a personal chat) only the
 * person's own key is used, since the server's dictation is charged to a team. `discarded` is asked right before
 * anything leaves, so a take discarded while the offer was read sends nothing.
 */
export async function sendTake<R>(
  deps: TakeDeps<R>,
  teamId: string | undefined,
  file: Recording,
  prompt: string | undefined,
  discarded: () => boolean,
): Promise<R> {
  const at = deps.userId()
  const signed = await deps.signed
  const gate = () => {
    if (discarded()) throw new TakeDiscarded()
  }

  // No one signed in to this window: no pick applies, and dictation stays the Nuphos request.
  if (!at) {
    if (!teamId) throw new Error('Not signed in')
    gate()

    return deps.nuphos(teamId, file, prompt)
  }
  // The account is checked before anything else: the take goes out under the one that recorded
  // it, and its pick is read by that account, never by whichever is signed in by now.
  if (!signed) throw new Error('Not signed in')
  const as = signed.account

  if (as !== deps.account(at)) throw new Error('The account changed while the take was sent')
  // Before anything is asked of a server: this needs no network, no HTTPS and no key, and a
  // failure never sends the recording to a service instead.
  if (localDictationOn(as, deps.storage)) {
    const wav = await deps.toWav(file)

    gate()

    return deps.local(wav).catch((err: unknown) => {
      throw explained(err, null)
    })
  }
  const picked = savedVoiceToText(as, deps.storage)

  if (!signed.safe) {
    // A provider the person picked never becomes the server's dictation, here neither.
    if (!teamId || (picked && picked !== 'server') || savedModelSelection(as, 'stt', deps.storage))
      throw explained(coded('voice_insecure_server'), null)
    gate()

    return deps.nuphosAs(as, teamId, file, prompt)
  }
  const { voice, keys, unknown } = await deps.offer(at)

  if (at !== deps.userId() || deps.account(at) !== as)
    throw new Error('The account changed while the take was sent')
  const model = savedModelSelection(as, 'stt', deps.storage)

  if (model) {
    const blocked = unknown
      ? 'voice_provider_unreachable'
      : modelChoiceHeld('stt', voice?.modelCatalog, model, keys)

    if (blocked || model.model === null)
      throw explained(coded(blocked ?? 'voice_choice_invalid'), voice)
    gate()
    try {
      const formats = offeredModel('stt', voice?.modelCatalog, model)?.audioFormats
      const format = file.filename.split('.').at(-1)?.toLowerCase() ?? ''
      const convert =
        model.provider === 'meta' || (formats?.includes('wav') && !formats.includes(format))

      if (!convert && formats?.length && !formats.includes(format))
        throw coded('voice_audio_invalid')
      const audio = convert ? { ...file, ...(await deps.toWav(file)) } : file

      gate()
      if (at !== deps.userId() || deps.account(at) !== as)
        throw new Error('The account changed while the take was sent')

      return await deps.provider(
        as,
        model.provider,
        audio,
        prompt,
        undefined,
        voice?.dictationHints,
        model.model,
      )
    } catch (err) {
      throw explained(
        parseAtlasError(err).code === 'not_found' ? coded('voice_choice_invalid') : err,
        voice,
      )
    }
  }
  const chosen = savedVoiceToText(as, deps.storage)
  const provider = voiceToTextProvider(chosen, voice, keys)
  const held = teamId
    ? voiceToTextHeld(chosen, voice, keys, unknown)
    : personalDictationHeld(chosen, voice, keys, unknown)

  if (held) throw explained(coded(held), voice)
  gate()

  try {
    // The server's dictation goes out like the person's own: same account, AI sharing notice,
    // no redirect, so a withdrawn consent or a switched account sends nothing.
    if (provider === 'meta') {
      const wav = await deps.toWav(file)

      gate()

      return await deps.provider(as, provider, wav, prompt, undefined, voice?.dictationHints)
    }
    if (provider) {
      const reserve =
        voice?.reserve?.dictation && (await deps.reserve?.(at, voice.reserve, provider))

      gate()
      if (at !== deps.userId() || deps.account(at) !== as)
        throw new Error('The account changed while the take was sent')
      const result = await deps.provider(
        as,
        provider,
        file,
        prompt,
        reserve?.revision,
        voice?.dictationHints,
      )

      if (
        reserve &&
        !discarded() &&
        at === deps.userId() &&
        result &&
        typeof result === 'object' &&
        'reserveUsed' in result &&
        result.reserveUsed === true
      )
        deps.reserveUsed?.(reserve.provider)

      return result
    }
    if (!teamId) throw coded('voice_personal_key')

    return await deps.server(as, teamId, file, prompt)
  } catch (err) {
    throw explained(err, voice)
  }
}
