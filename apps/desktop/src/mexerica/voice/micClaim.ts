// One microphone owner across every window: the chat's dictation, the dictation shortcut and a
// meeting recording each claim the microphone in the main process before opening it. A meeting
// takes it over from a dictation; anything else waits until the holder releases it.

export type MicKind = 'chat' | 'global' | 'meeting'

export class MicBusyError extends Error {
  override name = 'MicBusyError'
}

const send = (action: 'claim' | 'release', kind: MicKind) =>
  window.api?.globalDictationMic?.(action, kind).catch(() => undefined)

/** The claim's own release, safe to call more than once; null while another holder has it. */
export async function claimMic(kind: MicKind): Promise<(() => void) | null> {
  const reply = await send('claim', kind)

  if (reply?.ok === false) return null
  let released = false

  return () => {
    if (released) return
    released = true
    void send('release', kind)
  }
}

/** Claims, then opens the microphone; a stale attempt gets nothing and keeps nothing open. */
export async function openClaimedMicrophone(
  kind: MicKind,
  stale: () => boolean,
): Promise<{ stream: MediaStream; release: () => void } | null> {
  const release = await claimMic(kind)

  if (!release) throw new MicBusyError()
  if (stale()) return (release(), null)
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })

    if (!stale()) return { stream, release }
    for (const track of stream.getTracks()) track.stop()
  } catch (cause) {
    release()
    throw cause
  }
  release()

  return null
}
