// One microphone owner across every window: the chat's dictation, the dictation shortcut and a
// meeting recording each claim the microphone in the main process before opening it. A meeting
// takes it over from a dictation once that dictation has let go; anything else waits.

import { openMicrophoneStream } from './microphone.ts'

export type MicKind = 'chat' | 'global' | 'meeting'

export class MicBusyError extends Error {
  override name = 'MicBusyError'
}

/** The claim's own release, safe to call more than once; null while another holder has it. */
const send = (action: 'claim' | 'release', kind: MicKind) =>
  window.api?.globalDictationMic?.(action, kind).catch(() => undefined)

export async function claimMic(kind: MicKind): Promise<(() => void) | null> {
  let released = false
  const release = () => {
    if (released) return
    released = true
    void send('release', kind)
  }

  if (!window.api?.globalDictationMic) return release
  const reply = await send('claim', kind)

  return reply?.ok === true ? release : null
}

/**
 * Claims, then opens the microphone. `hold` receives the release before the microphone is
 * asked for, so a cancel while the permission prompt is open gives the claim back at once.
 */
export async function openClaimedMicrophone(
  kind: MicKind,
  stale: () => boolean,
  hold: (release: () => void) => void,
): Promise<MediaStream | null> {
  const release = await claimMic(kind)

  if (!release) throw new MicBusyError()
  if (stale()) return (release(), null)
  hold(release)
  try {
    const stream = await openMicrophoneStream()

    if (!stale()) return stream
    for (const track of stream.getTracks()) track.stop()
  } catch (cause) {
    release()
    throw cause
  }
  release()

  return null
}
