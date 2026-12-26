// While a login's one-time code setup window is open (MEP-804), no agent stream that sees or
// drives the screen or the app's browser runs: Computer Use, the screen share (VNC), a browser
// call (scripts, captures, recordings, network logs, devtools) and a phone watching a browser
// tab. Opening the window closes the ones already running, from any conversation, and refuses
// new ones until the last setup window is gone. Every local stream passes through `guardStream`
// (tunnel-streams.ts); what outlives a stream, such as a tab's recording, ends through `onHold`
// (recording-owners.ts).

/** What this needs of a local stream. */
type Stream = {
  readonly browserSignal?: AbortSignal
  close: (code?: number, reason?: string) => void
  addEventListener: (type: string, listener: () => void) => void
}

/** The stream purposes that see or drive the screen or a browser tab. */
export const SEEING_PURPOSES: ReadonlySet<string> = new Set([
  'cua',
  'vnc',
  'browser',
  'browserView',
])
/** The close reason the agent's tool reads. */
export const HELD_REASON = 'A Vault setup window is open on this computer'

let held = 0
const running = new Set<Stream>()
const enders = new Set<() => void>()

/** Runs `end` each time a setup window opens: it stops what the streams left running. */
export function onHold(end: () => void): void {
  enders.add(end)
}

/** Runs `work`, ignoring what it throws: cleanup of something that may be gone already. */
export function quietly(work: () => void): void {
  try {
    work()
  } catch {
    // Gone already: nothing left to end.
  }
}

/** Opens the stream for `purpose`, or refuses it with null while a setup window is open. */
export function guardStream<T extends Stream>(
  purpose: string,
  open: () => T | null | undefined,
): T | null | undefined {
  if (!SEEING_PURPOSES.has(purpose)) return open()
  if (held > 0) return null
  const stream = open()

  if (stream) {
    running.add(stream)
    stream.addEventListener('close', () => running.delete(stream))
  }

  return stream
}

/** Whether a setup window is open now. */
export const captureHeld = () => held > 0

/**
 * Closes every seeing stream and holds new ones off until the returned release runs, once.
 * Release it when the setup window is gone.
 */
export function holdCapture(handoff?: AbortSignal): () => void {
  held += 1
  // Each one on its own: a stream or tab that throws (destroyed already) never stops the rest,
  // nor keeps the hold from coming back to the caller to be released.
  for (const stream of running) {
    // The one-shot handoff call must be allowed to acknowledge the pause.
    if (handoff && stream.browserSignal === handoff) continue
    running.delete(stream)
    quietly(() => {
      stream.close(1008, HELD_REASON)
    })
  }
  for (const end of enders) quietly(end)
  let released = false

  return () => {
    if (released) return
    released = true
    held -= 1
  }
}
