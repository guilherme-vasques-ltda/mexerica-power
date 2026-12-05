import { parseAtlasError } from '../../api/errors.ts'

import {
  savedVoiceToText,
  voiceToTextFailure,
  voiceToTextHeld,
  voiceToTextProvider,
} from './voice-to-text.ts'

import type { VoiceCapabilities, VoiceKey, VoiceProvider } from './contract.ts'

export type Recording = { filename: string; bytes: Uint8Array; contentType?: string }

type Signed = { account: string; safe: boolean } | null

/** Everything a take needs from the window, so the decision is tested without one. */
export type TakeDeps<R = unknown> = {
  /** The person signed in to this window now. */
  userId: () => string | undefined
  /** `<user>@<server>` for a person here, or null. */
  account: (userId: string) => string | null
  /** The account the main process sends under, read when the window was opened. */
  signed: Promise<Signed> | null
  offer: (
    userId: string,
  ) => Promise<{ voice: VoiceCapabilities | null; keys: VoiceKey[] | undefined; unknown: boolean }>
  storage?: Pick<Storage, 'getItem'>
  /** Nuphos' own dictation request, unchanged. */
  nuphos: (teamId: string, file: Recording, prompt?: string) => Promise<R>
  provider: (
    account: string,
    provider: VoiceProvider,
    file: Recording,
    prompt?: string,
  ) => Promise<R>
  server: (account: string, teamId: string, file: Recording, prompt?: string) => Promise<R>
}

const coded = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: '', code })}`)

/** A failure the person can act on, in their language, shown like a server error. */
function explained(err: unknown, voice: VoiceCapabilities | null): unknown {
  const text = voiceToTextFailure(parseAtlasError(err).code, voice)

  return text
    ? new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: text, code: 'voice_to_text' })}`)
    : err
}

/** Thrown instead of sending when the take was discarded while its route was being decided. */
export class TakeDiscarded extends Error {
  constructor() {
    super('The take was discarded')
  }
}

/**
 * Sends one take where the person's pick says, or refuses. `discarded` is asked right before
 * anything leaves, so a take discarded while the offer was read sends nothing.
 */
export async function sendTake<R>(
  deps: TakeDeps<R>,
  teamId: string,
  file: Recording,
  prompt: string | undefined,
  discarded: () => boolean,
): Promise<R> {
  const at = deps.userId()
  const signed = await deps.signed
  const gate = () => {
    if (discarded()) throw new TakeDiscarded()
  }

  // Decided by the server's address alone, before any voice request: on plain HTTP nothing of
  // voice is asked or sent, and dictation stays the Nuphos request exactly as it was.
  if (!at) {
    gate()

    return deps.nuphos(teamId, file, prompt)
  }
  const here = deps.account(at)
  const picked = savedVoiceToText(here, deps.storage)

  if (signed?.safe === false) {
    // A provider the person picked never becomes the server's dictation, here neither.
    if (picked && picked !== 'server') throw explained(coded('voice_insecure_server'), null)
    gate()

    return deps.nuphos(teamId, file, prompt)
  }
  if (!signed) throw new Error('Not signed in')
  if (signed.account !== here) throw new Error('The account changed while the take was sent')
  const { voice, keys, unknown } = await deps.offer(at)

  if (at !== deps.userId() || deps.account(at) !== here)
    throw new Error('The account changed while the take was sent')
  const chosen = savedVoiceToText(here, deps.storage)
  const provider = voiceToTextProvider(chosen, voice, keys)
  const held = voiceToTextHeld(chosen, voice, keys, unknown)

  if (held) throw explained(coded(held), voice)
  gate()

  try {
    // The server's dictation goes out like the person's own: same account, AI sharing notice,
    // no redirect, so a withdrawn consent or a switched account sends nothing.
    if (provider) return await deps.provider(signed.account, provider, file, prompt)

    return await deps.server(signed.account, teamId, file, prompt)
  } catch (err) {
    throw explained(err, voice)
  }
}
