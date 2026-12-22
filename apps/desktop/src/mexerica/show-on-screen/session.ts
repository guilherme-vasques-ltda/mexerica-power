// "Show on screen", from the shortcut to the message: frame an area, ask by voice, check the
// preview, send. The picture lives only in this session's memory. Cancelling, failing or changing
// teams drops it, and nothing reaches a conversation before the person presses Send.
import type {
  PanelAction,
  PanelView,
  RegionResult,
  ShowOnScreenNotice,
} from '../../../shared/mexerica/show-on-screen'
import type { DictationNotice, DictationPhase } from '../voice/globalDictationCapture'

export type ShowOnScreenPhase =
  'idle' | 'selecting_region' | 'capturing_voice' | 'transcribing' | 'ready' | 'sending'

/** The open conversation; `key` tells one from another, `label` is what the person reads. */
export type Destination = { key: string; label: string }

export type Question = { bytes: Uint8Array; text: string }

/** `sent` went out, `handed` is being sent by the conversation, which tells how it went, `draft`
 *  waits in the conversation, `moved` means another one is open now. */
export type AskResult = 'sent' | 'handed' | 'draft' | 'moved'

type Voice = {
  phase(): DictationPhase
  subscribe(listener: () => void): () => void
  toggle(): Promise<void>
  stop(): Promise<void>
  cancel(): void
}

export type ShowOnScreenDeps = {
  select: () => Promise<RegionResult>
  cancelSelect: () => void
  destination: () => Destination | null
  /** `current` turns false once the session ended: nothing may be sent after that. */
  ask: (destination: Destination, question: Question, current: () => boolean) => Promise<AskResult>
  activeTeam: () => string | null
  micBusy: () => 'meeting' | 'dictation' | null
  createVoice: (hooks: {
    deliver: (text: string) => Promise<void>
    notify: (notice: DictationNotice) => void
  }) => Voice
  publish: (view: PanelView | null) => void
  allowScreen: () => void
  /** Brings the app forward, when the next step is there. */
  raise: () => void
  now?: () => number
  every?: (run: () => void, ms: number) => () => void
}

const WATCH_MS = 500

/** What a voice notice means here; the ones left out are already told by the panel itself. */
const VOICE_FAILURE: Partial<Record<DictationNotice, ShowOnScreenNotice>> = {
  paused_for_meeting: 'paused_for_meeting',
  mic_busy: 'mic_busy',
  mic_unavailable: 'mic_unavailable',
  mic_missing: 'mic_missing',
  no_team: 'no_team',
  team_changed: 'team_changed',
  failed: 'voice_failed',
}

export function createShowOnScreen(deps: ShowOnScreenDeps) {
  const now = deps.now ?? (() => Date.now())
  const every =
    deps.every ??
    ((run, ms) => {
      const timer = setInterval(run, ms)

      return () => clearInterval(timer)
    })
  let phase: ShowOnScreenPhase = 'idle'
  let generation = 0
  let bytes: Uint8Array | null = null
  let text = ''
  let destination: Destination | null = null
  let revision = 0
  let teamId: string | null = null
  let startedAt: number | null = null
  let problem: Extract<PanelView, { kind: 'preview' }>['problem'] = null
  let stopWatch: (() => void) | null = null

  const voice = deps.createVoice({
    deliver: async (heard) => preview(heard),
    notify: (notice) => {
      if (phase !== 'capturing_voice' && phase !== 'transcribing') return
      // Silence is not a failure: the question can still be typed.
      if (notice === 'no_speech') return preview('')
      const failure = VOICE_FAILURE[notice]

      if (failure) end(failure)
    },
  })

  voice.subscribe(() => {
    const step = voice.phase()

    if (phase === 'capturing_voice' && step === 'recording') {
      startedAt = now()
      publish()
    } else if (phase === 'capturing_voice' && step === 'transcribing') {
      phase = 'transcribing'
      publish()
    }
  })

  function publish(): void {
    const label = destination?.label ?? ''

    if (phase === 'capturing_voice')
      deps.publish({ kind: 'listening', startedAt, destination: label })
    else if (phase === 'transcribing') deps.publish({ kind: 'transcribing', destination: label })
    else if ((phase === 'ready' || phase === 'sending') && bytes)
      deps.publish({
        kind: 'preview',
        image: bytes,
        text,
        destination: label,
        revision,
        sending: phase === 'sending',
        problem,
      })
  }

  /** Drops the picture, the voice and the text, whatever the step, and says why when needed. */
  function end(notice: ShowOnScreenNotice | null): void {
    const was = phase

    generation += 1
    phase = 'idle'
    bytes?.fill(0)
    bytes = null
    text = ''
    destination = null
    teamId = null
    startedAt = null
    problem = null
    stopWatch?.()
    stopWatch = null
    if (was === 'selecting_region') deps.cancelSelect()
    voice.cancel()
    deps.publish(notice ? { kind: 'notice', notice } : null)
    if (notice === 'saved_draft' || notice === 'no_conversation') deps.raise()
  }

  function preview(heard: string): void {
    if (phase !== 'capturing_voice' && phase !== 'transcribing') return
    phase = 'ready'
    text = heard
    publish()
  }

  function watch(): void {
    // A message on its way is told by its own result; `ask` checks the team before it leaves.
    if (phase === 'sending') return
    if (deps.activeTeam() !== teamId) return end('team_changed')
    if (phase !== 'ready') return
    const current = deps.destination()

    if (!current || (current.key === destination?.key && current.label === destination.label))
      return
    if (current.key === destination?.key) destination = current
    else redirect(current)
    publish()
  }

  /** Another conversation is open: the panel names it before anything can be sent there. */
  function redirect(next: Destination): void {
    destination = next
    revision += 1
    problem = 'destination_changed'
  }

  async function start(meeting: boolean): Promise<void> {
    const busy = meeting ? 'meeting' : deps.micBusy()
    const team = deps.activeTeam()
    const open = deps.destination()

    if (busy) return end(busy === 'meeting' ? 'paused_for_meeting' : 'mic_busy')
    if (!team) return end('no_team')
    if (!open) return end('no_conversation')
    // Clears a notice still on screen, so it is never in the picture.
    end(null)
    const mine = ++generation

    phase = 'selecting_region'
    teamId = team
    destination = open
    stopWatch = every(watch, WATCH_MS)
    const picked = await deps.select().catch((): RegionResult => ({ ok: false, reason: 'failed' }))

    if (mine !== generation) {
      if (picked.ok) picked.bytes.fill(0)

      return
    }
    if (!picked.ok) {
      phase = 'idle'
      if (picked.reason === 'cancelled') return end(null)

      return end(picked.reason === 'failed' ? 'capture_failed' : picked.reason)
    }
    bytes = picked.bytes
    phase = 'capturing_voice'
    publish()
    await voice.toggle()
  }

  async function send(question: string, seen: number): Promise<void> {
    if (phase !== 'ready') return
    text = question
    watch()
    // The person pressed Send under another conversation's name: show the new one and wait.
    if (phase !== 'ready' || !bytes || !destination || seen !== revision) return
    const mine = generation

    phase = 'sending'
    problem = null
    publish()
    try {
      const result = await deps.ask(
        destination,
        { bytes, text: question.trim() },
        () => mine === generation && deps.activeTeam() === teamId,
      )

      if (mine !== generation) return
      if (result === 'moved') {
        phase = 'ready'
        redirect(deps.destination() ?? destination)
        publish()

        return
      }
      end(result === 'draft' ? 'saved_draft' : result)
    } catch {
      if (mine !== generation) return
      phase = 'ready'
      problem = 'send_failed'
      publish()
    }
  }

  return {
    phase: () => phase,
    /** The shortcut: starts a session, or stops listening while one records. */
    async trigger(meeting = false): Promise<void> {
      if (phase === 'idle') return start(meeting)
      if (phase === 'capturing_voice') return voice.stop()
    },
    async act(action: PanelAction): Promise<void> {
      if (action.kind === 'stop') return voice.stop()
      if (action.kind === 'send') return send(action.text, action.revision)
      // Too late to take it back: the panel stays and says whether it went out.
      if (phase === 'sending') return
      if (action.kind === 'allow') deps.allowScreen()
      end(null)
    },
    /** A meeting takes the microphone from the question, never from a preview already made. */
    meetingStarting(): void {
      if (phase === 'capturing_voice' || phase === 'transcribing') end('paused_for_meeting')
    },
    cancel(): void {
      if (phase !== 'idle') end(null)
    },
  }
}
