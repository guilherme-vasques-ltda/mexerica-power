import clsx from 'clsx'
import { useReducedMotion } from 'framer-motion'
import { useId, useImperativeHandle, useRef, useState } from 'react'

import { APPROVAL_TTL_MS } from '../../../../../packages/skyberga/src/v1.3.ts'
import { Button } from '../../components/ui/button'
import { Kbd } from '../../components/ui/kbd'

import { sky } from './copy.ts'
import { actionPhrase, actionVerb, middleTruncate, roleLabel } from './describe.ts'
import { KEY_ON_FILL } from './key-hint.ts'
import { MODE_COPY } from './mode.ts'
import { DEFAULT_SHORTCUTS, shortcutText } from './shortcut-rules.ts'
import { useClickGuard } from './useClickGuard.ts'
import { useClock } from './useClock.ts'

import type { ApprovalChallenge, OverlayTarget } from '../../../../../packages/skyberga/src/v1.3.ts'
import type { ExecutionMode } from './bridge.ts'
import type { FocusEvent, KeyboardEvent, ReactNode, Ref } from 'react'

/** Enter counts only this long after the card took focus: a key already on its way does not. */
export const APPROVAL_FOCUS_GUARD_MS = 250

const URGENT_SECONDS = 5

const LOCK_COPY = {
  password: 'Password field',
  vault: 'Vault|lock',
  payment: 'Payment|lock',
} as const

/** What the panel can ask of the card: to take the keyboard, as main requested. */
export type ApprovalCardHandle = { focus: () => void }

export type ApprovalCardProps = {
  approval: ApprovalChallenge
  /** The redacted target the ticket is bound to: app, window title and label. */
  target: OverlayTarget
  /** Resolves to false when main did not take the answer: the card then takes another. */
  onDecide: (decision: 'approve' | 'deny') => unknown
  /** The panel already says why, so the card does not say it again. */
  toldAbove?: boolean
  /** The mode the action would be done in, named so the person knows what a yes means. */
  mode?: ExecutionMode
  /** The combo that brings focus to the card, to name it in the hint. */
  focusShortcut?: string
  now?: () => number
  handle?: Ref<ApprovalCardHandle>
}

function Fact({ term, children, mono }: { term: string; children: ReactNode; mono?: boolean }) {
  return (
    <>
      <dt className="text-tertiary">{term}</dt>
      <dd className={clsx('min-w-0 break-words text-main', mono && 'font-mono text-[11.5px]')}>
        {children}
      </dd>
    </>
  )
}

/** The target as a tag: the same outlined square the overlay draws around it on screen. */
function TargetTag({ label }: { label: string }) {
  return (
    <span className="ml-0.5 inline-flex max-w-full items-center gap-1 rounded-md bg-state-selected px-1.5 py-0.5 align-middle text-[12px] font-semibold text-main">
      <span aria-hidden className="size-2.5 shrink-0 rounded-[3px] border-2 border-line-brand" />
      <span className="truncate">{label}</span>
    </span>
  )
}

/** App, window, target and the exact action, all redacted by main before they get here. */
function Facts({
  approval,
  target,
  mode,
}: Pick<ApprovalCardProps, 'approval' | 'target' | 'mode'>) {
  const { lock } = approval

  return (
    <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
      {lock && <Fact term={sky('Why|lock')}>{sky(LOCK_COPY[lock])}</Fact>}
      <Fact term={sky('App')}>{target.appName}</Fact>
      {target.redactedWindowTitle && (
        <Fact term={sky('Window')}>{middleTruncate(target.redactedWindowTitle)}</Fact>
      )}
      <Fact term={sky('Target')}>
        {sky('{role} “{label}”', {
          role: roleLabel(target.semantic.role),
          label: target.semantic.redactedLabel,
        })}
      </Fact>
      <Fact term={sky('Action')} mono>
        {approval.redactedSummary}
      </Fact>
      {mode && (
        <Fact term={sky('Mode')}>
          {sky('{mode} · {what}', {
            mode: sky(MODE_COPY[mode].label),
            what: sky(MODE_COPY[mode].line),
          })}
        </Fact>
      )}
    </dl>
  )
}

function Countdown({ remainingMs }: { remainingMs: number }) {
  const reduceMotion = useReducedMotion() ?? false
  const seconds = Math.ceil(remainingMs / 1000)
  // Reduced motion: the bar moves in whole seconds, with no transition.
  const left = reduceMotion ? seconds * 1000 : remainingMs
  const urgent = seconds <= URGENT_SECONDS

  return (
    <div role="timer" aria-live="off" className="mt-3">
      <div aria-hidden className="h-1 overflow-hidden rounded-full bg-surface-muted">
        <span
          className="block h-full rounded-full bg-status-attention transition-[width] duration-[250ms] ease-linear motion-reduce:transition-none"
          style={{ width: `${String(Math.min(100, (left / APPROVAL_TTL_MS) * 100))}%` }}
        />
      </div>
      <p
        className={clsx(
          'mt-1.5 text-[12px] tabular-nums',
          urgent ? 'font-bold text-status-attention' : 'text-secondary',
        )}
      >
        {sky('Expires in {n} s', { n: seconds })}
      </p>
    </div>
  )
}

/**
 * One action, with those arguments, on that target, for 20 seconds. The card is born without
 * focus, so no Enter meant for another app or for the composer reaches it. Enter approves only
 * on the focused card, never on a repeat, never while a text is being composed, and never in
 * the first 250 ms after focus arrived or was asked for again. A click approves only once the
 * card has been on the page for CLICK_GUARD_MS. Esc declines. Main owns the
 * deadline; an expired card can only wait to be replaced.
 */
export function ApprovalCard({
  approval,
  target,
  onDecide,
  mode,
  focusShortcut = DEFAULT_SHORTCUTS.focusHud,
  now = Date.now,
  handle,
  toldAbove = false,
}: ApprovalCardProps) {
  const hintId = useId()
  const [focused, setFocused] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const focusedAt = useRef<number | null>(null)
  const decided = useRef<string | null>(null)
  const [refused, setRefused] = useState(false)
  const clickCounts = useClickGuard(approval.ticketId, now)
  const remainingMs = Math.max(0, approval.expiresAt - useClock(now))
  const expired = remainingMs === 0
  const label = target.semantic.redactedLabel
  const name = sky('Approval request: {action}, in {app}', {
    action: actionPhrase(approval.action, label),
    app: target.appName,
  })

  useImperativeHandle(handle, () => ({
    focus: () => {
      const card = root.current

      if (!card) return
      card.focus()
      if (!card.contains(card.ownerDocument.activeElement)) return
      // Every explicit request starts the wait again, even on a card that already had the
      // keyboard: the Enter that came with the request is never the one that approves.
      focusedAt.current = now()
      setFocused(true)
    },
  }))

  function decide(decision: 'approve' | 'deny') {
    if (decided.current === approval.ticketId) return
    if (decision === 'approve' && now() >= approval.expiresAt) return
    decided.current = approval.ticketId
    setRefused(false)
    void Promise.resolve(onDecide(decision)).then((taken) => {
      if (taken !== false) return
      decided.current = null
      setRefused(true)
    })
  }

  function onFocus(event: FocusEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget)) return
    focusedAt.current = now()
    setFocused(true)
  }

  function onBlur(event: FocusEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget)) return
    focusedAt.current = null
    setFocused(false)
  }

  /** Whether this Enter was meant for the card: a fresh press, after the focus settled. */
  function enterCounts(event: KeyboardEvent<HTMLDivElement>): boolean {
    if (event.repeat || event.nativeEvent.isComposing) return false

    return focusedAt.current !== null && now() - focusedAt.current >= APPROVAL_FOCUS_GUARD_MS
  }

  // Runs before the buttons see the key, so an Enter that does not count cannot press one.
  function onKeyDownCapture(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Enter' || enterCounts(event)) return
    event.preventDefault()
    event.stopPropagation()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      decide('deny')
    }
    // On a button, Enter presses that button. Only on the card itself does it approve.
    if (event.key === 'Enter' && event.target === event.currentTarget) {
      event.preventDefault()
      decide('approve')
    }
  }

  return (
    <div
      ref={root}
      role="group"
      tabIndex={0}
      aria-label={name}
      aria-describedby={hintId}
      data-focused={focused}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDownCapture={onKeyDownCapture}
      onKeyDown={onKeyDown}
      className={clsx(
        'rounded-xl bg-surface-sunken outline-none',
        focused ? 'border-2 border-action-primary p-[11px]' : 'border border-line-control p-3',
      )}
    >
      <p role="alert" className="text-[13px] font-semibold leading-5 text-main">
        {actionVerb(approval.action)} {label && <TargetTag label={label} />}
      </p>
      <Facts approval={approval} target={target} mode={mode} />
      {expired ? (
        <p role="status" className="mt-3 text-[12px] font-semibold text-status-attention">
          {sky('The approval expired. Nothing was done.')}
        </p>
      ) : (
        <Countdown remainingMs={remainingMs} />
      )}
      {/* Pressing a button focuses the card, so what focus shows already has its place: nothing
          moves between the press and the click. */}
      <p id={hintId} className="mt-1 grid text-[11.5px] text-tertiary">
        <span className={clsx('col-start-1 row-start-1', !focused && 'invisible')}>
          {sky('Card in focus. Enter approves, Esc declines.')}
        </span>
        <span className={clsx('col-start-1 row-start-1', focused && 'invisible')}>
          {sky('{keys} brings focus here. Without focus, Enter does not approve.', {
            keys: shortcutText(focusShortcut),
          })}
        </span>
      </p>
      <div className="mt-2.5 flex gap-2">
        <Button size="sm" disabled={expired} onClick={() => clickCounts() && decide('approve')}>
          {sky('Approve once')}
          <Kbd combo="enter" className={clsx(KEY_ON_FILL, !focused && 'invisible')} />
        </Button>
        <Button variant="secondary" size="sm" disabled={expired} onClick={() => decide('deny')}>
          {sky('Decline')}
          <Kbd combo="esc" className={clsx(!focused && 'invisible')} />
        </Button>
      </div>
      {refused && !toldAbove && !expired && (
        <p role="alert" className="mt-2 text-[12px] font-semibold text-status-danger">
          {sky('Your answer did not go through. Try again, or press {keys} first.', {
            keys: shortcutText(focusShortcut),
          })}
        </p>
      )}
    </div>
  )
}
