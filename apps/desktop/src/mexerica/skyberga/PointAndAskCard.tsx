import { useEffect, useRef, useState } from 'react'

import { CROP_TTL_MS } from '../../../../../packages/skyberga/src/v1.3.ts'
import { Button } from '../../components/ui/button'
import { Kbd } from '../../components/ui/kbd'
import { isWindows } from '../../lib/platform.ts'

import { sky } from './copy.ts'
import { CropPreview } from './CropPreview'
import { KEY_ON_FILL } from './key-hint.ts'
import { PointingChip } from './PointingChip'
import { PointPins } from './PointPins'
import { PointShell } from './PointShell'
import { ProtectedShield } from './ProtectedShield'
import { useClock } from './useClock.ts'

import type { PointingSelection } from '../../../../../packages/skyberga/src/v1.3.ts'
import type { PointPinsProps } from './PointPins'
import type { KeyboardEvent } from 'react'

/** Enter on Send with the crop counts only this long after the button took focus. */
export const SEND_FOCUS_GUARD_MS = 250

const sendModifier = (event: KeyboardEvent) => (isWindows ? event.ctrlKey : event.metaKey)

const INPUT =
  'surface-raised h-9 w-full rounded-[14px] bg-surface-raised px-3 text-[13px] text-main outline-none placeholder:text-tertiary focus:ring-1 focus:ring-line-focus'

export type PointAndAskMessage = { text: string; withCrop: boolean }

export type PointAndAskCardProps = {
  /** The pending selection, or null when the release landed on something protected. */
  selection: PointingSelection | null
  /** Why nothing was captured, when there is no selection. */
  blocked?: 'forbidden_surface' | 'secure_input'
  /** A local, temporary address for `selection.cropPreviewRef`. Never a path, never bytes. */
  previewSrc?: string | null
  /** The host could not get a preview at all: said in its place, and the crop cannot be sent. */
  previewFailed?: boolean
  /** `chip` when the Mexerica composer already has focus: the crop waits there, unreviewed. */
  variant?: 'popup' | 'chip'
  /** Chip only: whether the preview is open. Left out, the chip opens it itself. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** What was said while pointing. Editable before it goes, and it may arrive a moment later. */
  initialText?: string
  now?: () => number
  /** `withCrop` is the explicit confirmation; `false` sends the words and no image. */
  onSend: (message: PointAndAskMessage) => void
  /** Discard, Esc or the chip's ×: the host erases the crop. */
  onDiscard: () => void
  /** The 60 s ran out: the host erases the crop even with the card still open. */
  onExpire?: () => void
  /** Point and Ask 1.1: the other targets pinned with this one. Left out, nothing changes. */
  pins?: PointPinsProps
}

/** The release landed on a protected app or a password field: nothing was captured. */
function ProtectedReview({ blocked, onSend, onDiscard }: PointAndAskCardProps) {
  return (
    <PointShell
      title={sky('This is protected')}
      subtitle={
        blocked === 'secure_input'
          ? sky('A password field is in focus. I captured nothing.')
          : sky('This is protected. I captured nothing.')
      }
      onClose={onDiscard}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onDiscard()
      }}
    >
      <ProtectedShield className="h-[120px]" />
      <div className="flex gap-2">
        <Button size="sm" onClick={() => onSend({ text: '', withCrop: false })}>
          {sky('Ask with text only')}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDiscard}>
          {sky('Close')}
        </Button>
      </div>
    </PointShell>
  )
}

type ReviewProps = PointAndAskCardProps & {
  selection: PointingSelection
  autoFocus: boolean
  /** What is left of the crop's 60 s, counted by the card that owns it. */
  leftMs: number
}

/**
 * The crop, seen before it goes. It leaves this Mac only by a click on Send with the crop, by
 * ⌘↵, or by Enter on that button once its focus has settled. Enter in the question field only
 * moves focus to the button, and nothing is sent after the 60 s the crop lives.
 */
function CropReview({ selection, previewSrc = null, now = Date.now, ...props }: ReviewProps) {
  const { leftMs } = props
  const [typed, setText] = useState<string | null>(null)
  const text = typed ?? props.initialText ?? ''
  // Which address drew, or failed to. Another address starts unseen, whatever the last one did.
  const [drawn, setDrawn] = useState<{ src: string; ok: boolean } | null>(null)
  const sendRef = useRef<HTMLButtonElement>(null)
  const focusedAt = useRef<number | null>(null)
  const deadline = selection.createdAt + CROP_TTL_MS
  const expired = leftMs === 0
  const question = text.trim()
  const seen = previewSrc !== null && drawn?.src === previewSrc ? drawn.ok : null
  const loaded = seen === true

  // Asked again at the moment of sending: the drawn countdown may be a tick behind.
  const alive = () => now() < deadline

  function sendWithCrop() {
    if (loaded && alive()) props.onSend({ text: question, withCrop: true })
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      props.onDiscard()
    }
    if (event.key !== 'Enter' || !sendModifier(event)) return
    event.preventDefault()
    if (!event.repeat && !event.nativeEvent.isComposing) sendWithCrop()
  }

  function onQuestionKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter' || sendModifier(event) || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (!event.repeat) sendRef.current?.focus()
  }

  function onSendKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'Enter' || sendModifier(event)) return
    // Handled here in full, so the browser's own Enter-presses-button never fires as well.
    event.preventDefault()
    const settled = focusedAt.current !== null && now() - focusedAt.current >= SEND_FOCUS_GUARD_MS

    if (!event.repeat && settled) sendWithCrop()
  }

  return (
    <PointShell
      title={sky('Check before sending')}
      subtitle={
        selection.ax
          ? sky('You pointed at “{target}”.', { target: selection.ax.redactedLabel })
          : sky('You pointed at an area of the screen.')
      }
      onClose={props.onDiscard}
      onKeyDown={onKeyDown}
    >
      {props.pins && <PointPins {...props.pins} now={now} />}
      <CropPreview
        selection={selection}
        src={previewSrc}
        failed={seen === false || (previewSrc === null && props.previewFailed === true)}
        expired={expired}
        secondsLeft={Math.ceil(leftMs / 1000)}
        onLoad={(src) => setDrawn({ src, ok: true })}
        onError={(src) => setDrawn({ src, ok: false })}
      />
      <input
        type="text"
        value={text}
        autoFocus={props.autoFocus}
        aria-label={sky('Your question')}
        placeholder={sky('What do you want to know about this?')}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onQuestionKeyDown}
        className={INPUT}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          ref={sendRef}
          size="sm"
          disabled={expired || !loaded}
          onFocus={() => {
            focusedAt.current = now()
          }}
          onBlur={() => {
            focusedAt.current = null
          }}
          onKeyDown={onSendKeyDown}
          onClick={sendWithCrop}
        >
          {sky('Send with the crop')}
          <Kbd combo="mod+enter" className={KEY_ON_FILL} />
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!question}
          onClick={() => props.onSend({ text: question, withCrop: false })}
        >
          {sky('Text only')}
        </Button>
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={props.onDiscard}>
          {sky('Discard')}
          <Kbd combo="esc" />
        </Button>
      </div>
    </PointShell>
  )
}

/**
 * A pending crop and its 60 s. The count runs here, above the preview, so it runs the same with
 * the chip closed: when it ends the host is told once, to erase the crop, opened or not.
 */
function PendingCrop(props: PointAndAskCardProps & { selection: PointingSelection }) {
  const { selection, variant = 'popup', onOpenChange, onExpire } = props
  const [innerOpen, setInnerOpen] = useState(false)
  const told = useRef(false)
  const leftMs = Math.max(0, selection.createdAt + CROP_TTL_MS - useClock(props.now))
  const expired = leftMs === 0
  const open = props.open ?? innerOpen

  useEffect(() => {
    if (!expired || told.current) return
    told.current = true
    onExpire?.()
  }, [expired, onExpire])

  if (variant === 'popup') return <CropReview {...props} leftMs={leftMs} autoFocus />

  function setOpen(next: boolean) {
    setInnerOpen(next)
    onOpenChange?.(next)
  }

  return (
    <div className="space-y-2">
      <PointingChip
        selection={selection}
        expired={expired}
        onReview={() => setOpen(!open)}
        onRemove={props.onDiscard}
      />
      {open && <CropReview {...props} leftMs={leftMs} autoFocus={false} />}
    </div>
  )
}

/**
 * Point and Ask, after the keys are released. Nothing has been sent when this appears: the
 * person sees the redacted crop first, as a popup beside the target or as a pending chip in
 * the Mexerica composer, and only an explicit confirmation lets it leave this Mac.
 */
export function PointAndAskCard(props: PointAndAskCardProps) {
  const { selection } = props

  if (!selection) return <ProtectedReview {...props} />

  // One card per selection: a new crop starts unseen, unopened, with its own 60 s.
  return <PendingCrop key={selection.selectionId} {...props} selection={selection} />
}
