import clsx from 'clsx'
import { useImperativeHandle, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { isExecutionMode } from '../../../../../packages/skyberga/src/v1.3.ts'

import { liveNeedsPerson } from './bar-view.ts'
import { canResumeSession } from './bridge.ts'
import { sky } from './copy.ts'
import { hudView, refusedView } from './hud-view.ts'
import { HudBody } from './HudBody'
import { HudComposer } from './HudComposer'
import { HudHeader, HudLine } from './HudHeader'
import { LiveStrip } from './LiveStrip'
import { modeQuestion, questionStands } from './mode.ts'
import { useAutoClose } from './useAutoClose.ts'
import { useHudSession } from './useHudSession.ts'
import { VerifyNotice } from './VerifyNotice'

import type { ApprovalCardHandle } from './ApprovalCard'
import type {
  CommandError,
  ExecutionMode,
  SessionSnapshot,
  SkybergaBridge,
  SkybergaFocusTarget,
  SkybergaShortcuts,
} from './bridge.ts'
import type { HudAction } from './hud-copy.ts'
import type { HudView } from './hud-view.ts'
import type { HudVoice } from './HudComposer'
import type { ModeQuestion, SkybergaMode } from './mode.ts'
import type { HudLive } from './useHudLive.ts'
import type { VerifyHudNotice } from './VerifyNotice'
import type { Ref } from 'react'

/** How long an ended session stays on screen when the pointer is not over it. */
export const STOPPED_AUTO_CLOSE_MS = 12_000

/** Focus target requested by main; a missing approval card does nothing. */
export type SkybergaHudHandle = { focus: (target: SkybergaFocusTarget) => void }

export type SkybergaHudViewProps = {
  snapshot: SessionSnapshot | null
  refused?: CommandError | null
  shortcuts?: Partial<SkybergaShortcuts>
  resuming?: boolean
  /** Settings › Allow Act mode ceiling as last confirmed by main. */
  actAllowed?: boolean
  /** Modes whose first-time explanation the person already accepted on this Mac. */
  acknowledged?: readonly ExecutionMode[]
  voice?: HudVoice
  live?: HudLive
  draft?: string
  onDraftChange?: (draft: string) => void
  now?: () => number
  autoCloseMs?: number
  handle?: Ref<SkybergaHudHandle>
  fill?: boolean
  /** Inside the bar, which already has the state and the buttons: only what the bar lacks. */
  inBar?: { open: boolean; small: boolean }
  onStop: () => void
  onClose: () => void
  onResume: () => void
  onModeChange: (mode: SkybergaMode) => void
  onApproval: (decision: 'approve' | 'deny', ticketId: string) => void
  onSend: (text: string) => void
  onAction?: (action: HudAction) => void
  onAcknowledged?: (mode: ExecutionMode) => void
  onReleaseFocus?: () => void
  cornerStatus?: boolean
  inkCount?: number
  onClearInk?: () => void
  /** Read-only Phase 4 verification result; shows "Done" only when `confirmed` is true. */
  verification?: VerifyHudNotice | null
}

/** The first-time question of a mode that acts, and what a choice of mode turns into. */
function useModeChoice(props: SkybergaHudViewProps, modeLocked: boolean) {
  const { snapshot, onModeChange } = props
  // The question that is open, with the place it was asked in. Null when none is.
  const [asked, setAsked] = useState<ModeQuestion | null>(null)
  const allowAct = (props.actAllowed ?? true) && !modeLocked
  const standing = (mode: SkybergaMode) => modeQuestion(snapshot, mode, allowAct)
  const open = asked !== null && questionStands(asked, standing(asked.mode), allowAct)

  // The question does not outlive what it was asked about. If Settings takes acting away, the
  // mode locks or changes, or the session or its generation changes, it is cancelled for good,
  // not just hidden.
  if (asked !== null && !open) setAsked(null)

  return {
    mode: snapshot?.mode ?? 'show',
    confirmingMode: open ? asked.mode : null,
    chooseMode: (next: SkybergaMode) => {
      if (next === snapshot?.mode) return
      if (!isExecutionMode(next)) {
        // Back to Show me needs no question, and drops one that was open.
        setAsked(null)
        onModeChange(next)

        return
      }
      const question = standing(next)

      // A mode that acts is only ever asked for where Settings allows it.
      if (question === null) return
      if (props.acknowledged?.includes(next)) {
        // Accepted before: it turns on at the click, and a question open for the other mode goes.
        setAsked(null)
        onModeChange(next)
      } else setAsked(question)
    },
    answerMode: (accepted: boolean) => {
      setAsked(null)
      // Checked again at the click: the answer counts only where the question still stands,
      // and only for the mode it was asked about.
      if (!accepted || asked === null || !questionStands(asked, standing(asked.mode), allowAct))
        return
      props.onAcknowledged?.(asked.mode)
      onModeChange(asked.mode)
    },
  }
}

/** What the panel keeps of its own: the draft, the first-time mode question, and where focus goes. */
function useHudControls(props: SkybergaHudViewProps, modeLocked: boolean) {
  const { snapshot, onResume, onStop, onAction } = props
  const [innerDraft, setInnerDraft] = useState('')
  const approvalRef = useRef<ApprovalCardHandle>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const choice = useModeChoice(props, modeLocked)

  // The keyboard goes where it was asked to go and nowhere else: a request for the composer
  // never lands on the card, and one for a card that is gone never lands on the composer.
  useImperativeHandle(props.handle, () => ({
    focus: (target) => {
      if (target === 'approval') approvalRef.current?.focus()
      else inputRef.current?.focus()
    },
  }))

  return {
    approvalRef,
    inputRef,
    draft: props.draft ?? innerDraft,
    setDraft: props.onDraftChange ?? setInnerDraft,
    ...choice,
    onNoticeAction: (action: HudAction) => {
      if (action === 'resume') {
        if (canResumeSession(snapshot) && !props.resuming) onResume()
      } else if (action === 'endSession') onStop()
      else {
        if (action === 'askWithText') inputRef.current?.focus()
        onAction?.(action)
      }
    },
  }
}

/** While Live is on there is something to stop, whatever the session is doing. */
function headerOf(
  view: HudView,
  { live, voice, snapshot, cornerStatus }: SkybergaHudViewProps,
): HudView {
  const header = live?.entry.on ? { ...view, headerAction: 'stop' as const } : view
  const phase = live?.view.phase

  if (
    (!snapshot || snapshot.state === 'idle') &&
    (phase === 'paused' || phase === 'connecting' || phase === 'unknown' || live?.error)
  )
    return { ...header, title: sky('Live'), subtitle: '' }

  if (!cornerStatus) return header

  if (
    voice?.recording ||
    (live?.view.phase === 'listening' &&
      live.view.media.some(({ kind, state }) => kind === 'mic' && state === 'live'))
  )
    return { ...header, title: sky('Listening') }
  if (snapshot?.state === 'observing' && snapshot.activity !== 'highlighting')
    return { ...header, title: sky('Thinking') }
  if (snapshot?.state === 'idle' && !live?.entry.on) return { ...header, title: sky('Ready') }

  return header
}

/** The view of a snapshot, or of a refusal when there is no session to show. */
function viewOf({ snapshot, refused, shortcuts }: SkybergaHudViewProps) {
  const options = { pointShortcut: shortcuts?.pointAndAsk }

  if (!snapshot && refused) return { view: refusedView(refused, options), refusedLine: null }

  return { view: hudView(snapshot, options), refusedLine: snapshot ? (refused ?? null) : null }
}

export function SkybergaHudView(props: SkybergaHudViewProps) {
  const { snapshot, now = Date.now, shortcuts } = props
  const { view, refusedLine } = viewOf(props)
  const controls = useHudControls(props, view.modeLocked)
  const hover = useAutoClose(
    snapshot?.state === 'stopped',
    props.autoCloseMs ?? STOPPED_AUTO_CLOSE_MS,
    props.onClose,
  )

  const composer = (
    <HudComposer
      live={props.live}
      draft={controls.draft}
      onDraftChange={controls.setDraft}
      onSend={props.onSend}
      onReleaseFocus={props.onReleaseFocus}
      mode={controls.mode}
      modeLocked={view.modeLocked}
      actAllowed={props.actAllowed ?? true}
      onModeChange={controls.chooseMode}
      jev={view.jev}
      onOpenJev={() => props.onAction?.('openSettings')}
      voice={props.voice}
      now={now}
      inputRef={controls.inputRef}
    />
  )
  const { inBar } = props

  if (inBar) {
    const { open, small } = inBar
    const failed = view.notice?.kind === 'error' ? view.notice : null

    return (
      <div
        data-bar-body={open ? 'open' : 'needs'}
        data-state={snapshot?.state ?? 'none'}
        className="max-w-full pb-1 empty:hidden"
      >
        {!small && props.onClearInk && (props.inkCount ?? 0) > 0 && (
          <Button variant="secondary" size="xs" className="mx-3 my-1" onClick={props.onClearInk}>
            {sky('Clear drawings')}
          </Button>
        )}
        <HudBody
          snapshot={snapshot}
          view={{
            ...view,
            notice: failed,
            ...(open ? {} : { hint: null, summary: null, evidence: null }),
          }}
          refused={refusedLine}
          resuming={props.resuming ?? false}
          confirmingMode={controls.confirmingMode}
          focusShortcut={shortcuts?.focusHud}
          now={now}
          approvalRef={controls.approvalRef}
          onApproval={props.onApproval}
          onNoticeAction={controls.onNoticeAction}
          onModeAnswer={controls.answerMode}
        />
        {props.verification && <VerifyNotice notice={props.verification} />}
        {props.live && (open || liveNeedsPerson(props.live, snapshot)) && (
          <LiveStrip live={props.live} />
        )}
        {open && composer}
      </div>
    )
  }
  const header = headerOf(view, props)

  return (
    <section
      role="region"
      aria-label={sky('Skyberga')}
      data-state={snapshot?.state ?? 'none'}
      data-tone={view.tone}
      data-fill={props.fill ? true : undefined}
      className={clsx(
        props.fill ? 'w-full' : 'w-[392px]',
        'max-w-full rounded-[18px] border border-line-control bg-surface-sheet font-sans text-main shadow-[0_18px_50px_rgba(0,0,0,0.28)]',
      )}
      {...hover}
    >
      <HudHeader
        view={header}
        inkCount={props.inkCount}
        onClearInk={props.onClearInk}
        onPress={header.headerAction === 'stop' ? props.onStop : props.onClose}
      />
      <HudLine view={view} />
      <HudBody
        snapshot={snapshot}
        view={view}
        refused={refusedLine}
        resuming={props.resuming ?? false}
        confirmingMode={controls.confirmingMode}
        focusShortcut={shortcuts?.focusHud}
        now={now}
        approvalRef={controls.approvalRef}
        onApproval={props.onApproval}
        onNoticeAction={controls.onNoticeAction}
        onModeAnswer={controls.answerMode}
      />
      {props.verification && <VerifyNotice notice={props.verification} />}
      {props.live && <LiveStrip live={props.live} />}
      {composer}
    </section>
  )
}

export type SkybergaHudProps = Omit<
  SkybergaHudViewProps,
  'snapshot' | 'refused' | 'resuming' | 'onStop' | 'onResume' | 'onModeChange' | 'onApproval'
> & {
  bridge: SkybergaBridge
  /** The conversation a new session belongs to. */
  conversationId: string
  /** Ask main for a session when the panel opens and there is none. Off by default. */
  autoStart?: boolean
}

/** The panel on a bridge: it turns each click into the `SessionCommand` of the live session. */
export function SkybergaHud({
  bridge,
  conversationId,
  autoStart = false,
  onAction,
  ...rest
}: SkybergaHudProps) {
  const hud = useHudSession(bridge, conversationId, autoStart)

  return (
    <SkybergaHudView
      {...rest}
      snapshot={hud.snapshot}
      refused={hud.refused}
      resuming={hud.resuming}
      onStop={hud.stop}
      onResume={hud.resume}
      onModeChange={hud.setMode}
      onApproval={hud.answerApproval}
      onAction={(action) => {
        // With no session there is nothing to retry but the start itself.
        if (action === 'retry' && !hud.snapshot) void hud.start()
        else onAction?.(action)
      }}
    />
  )
}
