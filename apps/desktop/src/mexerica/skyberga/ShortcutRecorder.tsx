import clsx from 'clsx'
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'
import {
  comboFromEvent,
  shortcutParts,
  shortcutProblem,
  shortcutProblemText,
  shortcutText,
} from './shortcut-rules.ts'

import type { KeyboardEvent } from 'react'

/** A combo as key caps, in Apple's order. */
export function ShortcutKeys({ combo, className }: { combo: string; className?: string }) {
  return (
    <kbd
      className={clsx(
        'inline-flex items-center gap-1 font-sans text-[12px] normal-case tracking-normal text-main',
        className,
      )}
    >
      {shortcutParts(combo).map((part) => (
        <span
          key={part}
          className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-line-control bg-surface-raised px-1.5"
        >
          {part}
        </span>
      ))}
    </kbd>
  )
}

const size = (combo: string) => (combo ? combo.split('+').length : 0)

/**
 * Shows a shortcut and records a new one. Change starts listening; the widest combination held
 * becomes the proposal once the keys are up; Save confirms it and Esc cancels. A refused
 * combination says why and cannot be saved, Control + Option first of all.
 */
export function ShortcutRecorder({
  name,
  combo,
  others,
  disabled = false,
  onSave,
}: {
  /** What the shortcut does, for the accessible names and the "already in use" message. */
  name: string
  combo: string
  /** The other Skyberga shortcuts, which this one may not repeat. */
  others: readonly { combo: string; name: string }[]
  disabled?: boolean
  onSave: (combo: string) => void
}) {
  const [recording, setRecording] = useState(false)
  const [proposal, setProposal] = useState('')
  // The keys of the press under way; a new press starts a new proposal.
  const pressing = useRef('')
  const verdict = proposal ? shortcutProblem(proposal, others) : null

  function finish() {
    pressing.current = ''
    setProposal('')
    setRecording(false)
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    // Tab still leaves the field: the keyboard is never trapped here.
    if (event.key === 'Tab') return
    event.preventDefault()
    const held = comboFromEvent(event)

    if (held === 'esc') {
      finish()

      return
    }
    if (size(held) < size(pressing.current)) return
    pressing.current = held
    setProposal(held)
  }

  function onKeyUp(event: KeyboardEvent<HTMLButtonElement>) {
    if (!event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) pressing.current = ''
  }

  if (!recording)
    return (
      <div className="flex items-center gap-2">
        <span
          role="img"
          aria-label={sky('Shortcut for {name}: {keys}', { name, keys: shortcutText(combo) })}
        >
          <ShortcutKeys combo={combo} />
        </span>
        <Button
          size="xs"
          variant="secondary"
          disabled={disabled}
          onClick={() => setRecording(true)}
        >
          {sky('Change')}
        </Button>
      </div>
    )

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex items-center gap-2">
        <button
          type="button"
          autoFocus
          aria-label={sky(
            'Recording the shortcut for {name}. Press the new combination, or Esc to cancel.',
            { name },
          )}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          className="inline-flex h-8 min-w-[168px] items-center justify-center rounded-lg border border-line-focus bg-surface-sheet px-2 text-[12px] text-tertiary outline-none ring-1 ring-line-focus"
        >
          {proposal ? <ShortcutKeys combo={proposal} /> : sky('Press the new combination…')}
        </button>
        <Button
          size="xs"
          disabled={!proposal || verdict !== null}
          onClick={() => {
            onSave(proposal)
            finish()
          }}
        >
          {sky('Save')}
        </Button>
        <Button size="xs" variant="ghost" onClick={finish}>
          {sky('Cancel')}
        </Button>
      </div>
      {verdict && (
        <p role="alert" className="text-[12px] text-status-danger">
          {shortcutProblemText(verdict)}
        </p>
      )}
    </div>
  )
}
