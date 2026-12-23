// The one microphone capture behind the system-wide dictation shortcut. Every start reserves the
// capture before asking for the microphone, so a second press, a meeting, turning the shortcut off
// or a team change can cancel it; a microphone granted after a cancel is stopped at once.

import { isMicrophoneMissing } from './microphone.ts'

export type DictationPhase = 'idle' | 'starting' | 'recording' | 'transcribing'

export type DictationNotice =
  | 'paused_for_meeting'
  | 'mic_busy'
  | 'no_team'
  | 'mic_unavailable'
  | 'mic_missing'
  | 'listening_in_background'
  | 'time_limit'
  | 'team_changed'
  | 'no_speech'
  | 'copied'
  | 'failed'

type Track = { stop(): void }
type Stream = { getTracks(): Track[] }
type Recorder = {
  readonly state: string
  readonly mimeType: string
  start(timeslice: number): void
  stop(): void
  addEventListener(type: 'stop', listener: () => void, options: { once: true }): void
}

export type DictationCaptureDeps = {
  getUserMedia: () => Promise<Stream>
  createRecorder: (stream: Stream, onData: (data: Blob) => void) => Recorder
  /** The account signed in, read when the recording starts and handed to `transcribe`. */
  account?: () => Promise<string | null>
  /** `current` turns false once the capture is cancelled: nothing may be sent after that. */
  transcribe: (
    teamId: string,
    blob: Blob,
    mimeType: string,
    current: () => boolean,
    recordedBy: Promise<string | null> | undefined,
  ) => Promise<string>
  deliver: (text: string) => Promise<void>
  activeTeam: () => string | null
  /** Another capture holding the microphone: a meeting recording or the chat's dictation. */
  micBusy: () => 'meeting' | 'dictation' | null
  /** Reserves the microphone across windows: the claim's release, or null while it is taken. */
  claimMic: () => Promise<(() => void) | null>
  inBackground: () => boolean
  /** `reason` comes only with `failed`, when the person can do something about it. */
  notify: (notice: DictationNotice, reason?: string) => void
  /** What to tell the person about a failed transcription, or null when only a retry helps. */
  failure?: (err: unknown) => string | null
  maxMs: number
  setTimer?: (run: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export function createDictationCapture(deps: DictationCaptureDeps) {
  const setTimer = deps.setTimer ?? ((run, ms) => setTimeout(run, ms))
  const clearTimer =
    deps.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  const listeners = new Set<() => void>()
  let phase: DictationPhase = 'idle'
  let generation = 0
  let stream: Stream | null = null
  let recorder: Recorder | null = null
  let chunks: Blob[] = []
  let teamId: string | null = null
  let account: Promise<string | null> | undefined
  let capTimer: unknown = null
  let micRelease: (() => void) | null = null

  const setPhase = (next: DictationPhase) => {
    phase = next
    for (const listener of listeners) listener()
  }

  const release = () => {
    if (capTimer !== null) clearTimer(capTimer)
    capTimer = null
    for (const track of stream?.getTracks() ?? []) track.stop()
    stream = null
    recorder = null
    micRelease?.()
    micRelease = null
  }

  /** Drops the capture without transcribing anything, whatever stage it is in. */
  function cancel(): void {
    if (phase === 'idle') return
    generation += 1
    try {
      if (recorder && recorder.state !== 'inactive') recorder.stop()
    } catch {
      // The tracks are stopped below either way.
    }
    release()
    chunks = []
    teamId = null
    setPhase('idle')
  }

  async function start(): Promise<void> {
    if (phase !== 'idle') return
    const busy = deps.micBusy()

    if (busy) {
      deps.notify(busy === 'meeting' ? 'paused_for_meeting' : 'mic_busy')

      return
    }
    const team = deps.activeTeam()

    if (!team) {
      deps.notify('no_team')

      return
    }
    const mine = ++generation

    teamId = team
    account = deps.account?.()
    setPhase('starting')
    const claimed = await deps.claimMic()

    if (mine !== generation) return claimed?.()
    micRelease = claimed
    if (!claimed) {
      teamId = null
      setPhase('idle')
      deps.notify('mic_busy')

      return
    }
    let granted: Stream

    try {
      granted = await deps.getUserMedia()
    } catch (cause) {
      if (mine !== generation) return
      release()
      teamId = null
      setPhase('idle')
      deps.notify(isMicrophoneMissing(cause) ? 'mic_missing' : 'mic_unavailable')

      return
    }
    if (mine !== generation) {
      for (const track of granted.getTracks()) track.stop()

      return
    }
    stream = granted
    chunks = []
    try {
      const next = deps.createRecorder(granted, (data) => {
        if (mine !== generation) return
        if (deps.activeTeam() !== teamId) {
          cancel()
          deps.notify('team_changed')

          return
        }
        if (data.size > 0) chunks.push(data)
      })

      recorder = next
      next.addEventListener(
        'stop',
        () => {
          if (mine === generation && phase === 'recording') void stop()
        },
        { once: true },
      )
      next.start(500)
    } catch {
      cancel()
      deps.notify('mic_unavailable')

      return
    }
    capTimer = setTimer(() => {
      deps.notify('time_limit')
      void stop()
    }, deps.maxMs)
    setPhase('recording')
    if (deps.inBackground()) deps.notify('listening_in_background')
  }

  async function stop(): Promise<void> {
    if (phase !== 'recording') return
    const mine = generation
    const active = recorder
    const own = stream
    const mimeType = active?.mimeType || 'audio/webm'
    const team = teamId
    const recordedBy = account

    setPhase('transcribing')
    try {
      if (active && active.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          active.addEventListener('stop', () => resolve(), { once: true })
          active.stop()
        })
      }
    } catch {
      chunks = []
    } finally {
      if (mine === generation) release()
      else for (const track of own?.getTracks() ?? []) track.stop()
    }
    if (mine !== generation) return
    const blob = new Blob(chunks, { type: mimeType })

    chunks = []
    teamId = null
    if (!team || team !== deps.activeTeam()) {
      setPhase('idle')
      deps.notify('team_changed')

      return
    }
    if (blob.size === 0) {
      setPhase('idle')
      deps.notify('no_speech')

      return
    }
    try {
      const current = () => mine === generation && deps.activeTeam() === team
      const text = (await deps.transcribe(team, blob, mimeType, current, recordedBy)).trim()

      if (mine !== generation) return
      if (!current()) deps.notify('team_changed')
      else if (!text) deps.notify('no_speech')
      else {
        await deps.deliver(text)
        deps.notify('copied')
      }
    } catch (err) {
      if (mine === generation) deps.notify('failed', deps.failure?.(err) ?? undefined)
    } finally {
      if (mine === generation) setPhase('idle')
    }
  }

  return {
    phase: () => phase,
    subscribe(listener: () => void): () => void {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    /** The shortcut: starts when idle, stops and copies while recording, ignored mid-step. */
    toggle(): Promise<void> {
      if (phase === 'recording' && deps.micBusy()) {
        cancel()

        return Promise.resolve()
      }
      if (phase === 'recording') return stop()
      if (phase === 'idle') return start()

      return Promise.resolve()
    },
    stop,
    cancel,
  }
}
