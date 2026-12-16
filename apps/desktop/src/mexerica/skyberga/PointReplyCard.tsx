import { Check, ClipboardPaste, Copy, MessageSquare, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { MexeriquinhaImage } from '../MexeriquinhaImage'

import { sky } from './copy.ts'
import { POINT_FRAME } from './PointShell'

import type {
  PointPasteBlockedReason,
  PointReply,
  PointReplyAction,
  PointReplyResult,
} from '../../../../../packages/skyberga/src/v1.3.ts'
import type { SessionMode } from './bridge.ts'
import type { SkyKey } from './copy.ts'

/** How long "Copied" and "Pasted" stay on their button. */
export const REPLY_FEEDBACK_MS = 2000

type Failure = Extract<PointReplyResult, { ok: false }>['reason']
/** What main said of one action on this answer: done, or why not. Nothing else counts as done. */
export type PointReplyOutcome = { ok: true } | { ok: false; reason: Failure }

export type PointReplyCardProps = {
  reply: PointReply
  /**
   * The mode of the session. In Background nothing is pasted into the app: the contract keeps
   * pasting out of that mode, so the button is off and says so, whatever main said about the
   * place.
   */
  mode?: SessionMode
  /** Asks main to act on this answer. Main holds the text and the place; this page names neither. */
  onAction?: (action: PointReplyAction) => Promise<PointReplyOutcome>
}

const PASTE_BLOCKED: Record<PointPasteBlockedReason, SkyKey> = {
  target_protected: 'I do not paste here: this app is protected.',
  window_changed: 'I do not paste: the window changed since your question.',
  sensitive_input: 'I do not paste: a password field is in focus.',
  target_unavailable: 'I do not paste: the place it was meant for is gone.',
  paste_not_allowed: 'I do not paste: pasting is not allowed in this place.',
}
const FAILED: Record<Exclude<Failure, PointPasteBlockedReason>, SkyKey> = {
  stale_generation: 'This is no longer the current answer. Nothing was done.',
  stale_reply: 'This is no longer the current answer. Nothing was done.',
  policy_denied: 'Mexerica does not allow this here. Nothing was done.',
  comm_error: 'I could not reach Mexerica. Nothing was done.',
}
const isPasteBlock = (reason: Failure): reason is PointPasteBlockedReason =>
  Object.hasOwn(PASTE_BLOCKED, reason)

/** What the host said of an action, read again here: only an explicit yes is a yes. */
function readOutcome(said: unknown): PointReplyOutcome {
  const { ok, reason } = (typeof said === 'object' && said !== null ? said : {}) as {
    ok?: unknown
    reason?: unknown
  }

  if (ok === true) return { ok: true }
  const known = typeof reason === 'string' && (reason in PASTE_BLOCKED || reason in FAILED)

  return { ok: false, reason: known ? (reason as Failure) : 'comm_error' }
}

/** Why paste is off before any click: what main said with the answer, in the person's words. */
const blockedFromTheStart = (reply: PointReply): PointPasteBlockedReason | null =>
  reply.canPasteToTarget ? null : (reply.pasteBlockedReason ?? 'paste_not_allowed')

type Told = { action: PointReplyAction; outcome: PointReplyOutcome }

/** The three actions and what came of the last one. One runs at a time; none is assumed done. */
function useReplyActions(
  reply: PointReply,
  onAction: PointReplyCardProps['onAction'],
  pasteOff: boolean,
) {
  const [busy, setBusy] = useState<PointReplyAction | null>(null)
  const [told, setTold] = useState<Told | null>(null)
  // A paste main refused stays refused for this answer: the button does not invite a retry.
  const [refused, setRefused] = useState<PointPasteBlockedReason | null>(null)
  const mounted = useRef(false)
  const done = told?.outcome.ok ? told.action : null

  // Set on every mount, not only the first: under StrictMode React unmounts and mounts again,
  // and a flag cleared by that rehearsal would leave every answer from main unheard.
  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])
  // "Copied" and "Pasted" are said for a moment, then the button is itself again.
  useEffect(() => {
    if (!done) return
    const timer = setTimeout(() => setTold(null), REPLY_FEEDBACK_MS)

    return () => clearTimeout(timer)
  }, [done, told])

  async function run(action: PointReplyAction) {
    if (!onAction || busy) return
    if (action === 'paste_to_target' && (pasteOff || (blockedFromTheStart(reply) ?? refused)))
      return
    setBusy(action)
    setTold(null)
    let outcome: PointReplyOutcome = { ok: false, reason: 'comm_error' }

    try {
      outcome = readOutcome(await onAction(action))
    } catch {
      // No answer from main is not a yes.
    }
    if (!mounted.current) return
    setBusy(null)
    setTold({ action, outcome })
    if (action === 'paste_to_target' && !outcome.ok && isPasteBlock(outcome.reason))
      setRefused(outcome.reason)
  }

  return { busy, told, done, refused, run }
}

/** Why the last action did not happen. A blocked paste is said by `PasteNote`, not twice. */
function failureText(told: Told | null): string | null {
  if (!told || told.outcome.ok) return null
  const { reason } = told.outcome

  if (isPasteBlock(reason))
    return told.action === 'paste_to_target' ? null : sky(FAILED.policy_denied)

  return sky(FAILED[reason])
}

type Actions = ReturnType<typeof useReplyActions>

/** Copy, Paste into the app, Open in the conversation. Each says it is done only if main did. */
function ReplyButtons({
  actions,
  blocked,
  noteId,
}: {
  actions: Actions
  blocked: boolean
  noteId: string
}) {
  const { busy, done, run } = actions
  const off = busy !== null
  const copied = done === 'copy'
  const pasted = done === 'paste_to_target'

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="secondary" disabled={off} onClick={() => void run('copy')}>
        {copied ? <Check aria-hidden size={14} /> : <Copy aria-hidden size={14} />}
        {copied ? sky('Copied') : sky('Copy')}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        disabled={off || blocked}
        aria-describedby={blocked ? noteId : undefined}
        onClick={() => void run('paste_to_target')}
      >
        {pasted ? <Check aria-hidden size={14} /> : <ClipboardPaste aria-hidden size={14} />}
        {pasted ? sky('Pasted') : sky('Paste into the app')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={off}
        onClick={() => void run('open_conversation')}
      >
        <MessageSquare aria-hidden size={14} />
        {sky('Open in the conversation')}
      </Button>
      {(copied || pasted) && (
        <span role="status" className="sr-only">
          {copied ? sky('Copied') : sky('Pasted')}
        </span>
      )}
    </div>
  )
}

/** Why paste is off, beside the button. Said aloud only when main refused an actual click. */
function PasteNote({
  id,
  blocked,
  refused,
}: {
  id: string
  blocked: PointPasteBlockedReason
  refused: boolean
}) {
  return (
    <p
      id={id}
      role={refused ? 'alert' : undefined}
      data-paste-blocked={blocked}
      className="flex gap-1.5 text-[12px] leading-[17px] text-status-warning"
    >
      <TriangleAlert aria-hidden size={14} className="mt-0.5 shrink-0" />
      <span>
        {sky(PASTE_BLOCKED[blocked])}
        {refused && ` ${sky('Nothing was pasted.')}`}
      </span>
    </p>
  )
}

/**
 * The answer to what was pointed at, with what can be done with it: copy it, paste it into the
 * app it was asked about, or open it in the conversation. Main does all three, with the text
 * and the place it holds; this card only asks, and says "Copied" or "Pasted" only when main
 * said so. When pasting is not safe the button is off and the reason is written beside it.
 * With no `onAction` (a preload without 1.1) the answer is shown and there is nothing to press.
 */
export function PointReplyCard({ reply, mode, onAction }: PointReplyCardProps) {
  const noteId = useId()
  // Not offered in Background, and never assumed: the contract keeps pasting out of that mode.
  const byMode = mode === 'background'
  const actions = useReplyActions(reply, onAction, byMode)
  const blocked = byMode ? null : (blockedFromTheStart(reply) ?? actions.refused)
  const failure = failureText(actions.told)

  return (
    <section
      role="group"
      aria-label={sky('Answer from Skyberga')}
      data-point-reply
      className={POINT_FRAME}
    >
      <header className="flex items-start gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-avatar-sand">
          <MexeriquinhaImage
            art="berga"
            state="livre"
            size={32}
            className="size-8 object-contain"
          />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-bold leading-5">{sky('Answer from Skyberga')}</p>
          <p className="text-[12px] leading-4 text-secondary">
            {sky('About what you pointed at.')}
          </p>
        </div>
      </header>
      <p className="max-h-[168px] overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-line-control bg-surface-sunken px-3 py-2 text-[13px] leading-5 text-main">
        {reply.text}
      </p>
      {onAction && (
        <ReplyButtons actions={actions} blocked={byMode || blocked !== null} noteId={noteId} />
      )}
      {onAction && byMode && (
        <p
          id={noteId}
          data-paste-blocked="background"
          className="flex gap-1.5 text-[12px] leading-[17px] text-secondary"
        >
          <TriangleAlert aria-hidden size={14} className="mt-0.5 shrink-0 text-status-warning" />
          {sky('In Background mode I do not paste into the app. Copy it, or switch to Act.')}
        </p>
      )}
      {onAction && blocked && (
        <PasteNote id={noteId} blocked={blocked} refused={actions.refused !== null} />
      )}
      {failure && (
        <p role="alert" className="text-[12px] font-semibold text-status-danger">
          {failure}
        </p>
      )}
    </section>
  )
}
