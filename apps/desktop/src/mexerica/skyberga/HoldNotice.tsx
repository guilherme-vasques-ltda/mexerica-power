// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'
import { isSeenKind, SEEN_ANSWERS, SEEN_QUESTION } from './seen-words.ts'
import { SeenQuestion } from './SeenQuestion.tsx'

import type { BarEnding, BarProof } from '../../../../../packages/skyberga/src/bar.ts'

type Props = { ending: BarEnding; answer: (proof: BarProof) => void }

function visibleCenter(element: Element | null) {
  if (!element || !element.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }))
    return null
  const { left, top, width, height, right, bottom } = element.getBoundingClientRect()
  const x = left + width / 2
  const y = top + height / 2

  if (
    width < 1 ||
    height < 1 ||
    left < 0 ||
    top < 0 ||
    right > window.innerWidth ||
    bottom > window.innerHeight ||
    !element.contains(document.elementFromPoint(x, y))
  )
    return null

  return { x, y }
}

const QUESTION = {
  send: ['Send?', 'Send to {to}?'],
  delete: ['Delete?', 'Delete {to}?'],
  pay: ['Pay?', 'Pay {to}?'],
  approve: ['Press it?', 'Press “{to}”?'],
} as const

/** Each button says what it does: nobody has to read the question again to know what "yes" is. */
const ANSWERS = {
  send: ["Don't send", 'Send'],
  delete: ["Don't delete", 'Delete'],
  pay: ["Don't pay", 'Pay'],
  approve: ['No', 'Yes'],
} as const

function MessageText({ text }: { text: string }) {
  const body = useRef<HTMLParagraphElement>(null)
  const [cut, setCut] = useState(false)
  const [all, setAll] = useState(false)

  useLayoutEffect(() => {
    const element = body.current

    if (element && !all) setCut(element.scrollHeight > element.clientHeight)
  }, [text, all])

  return (
    <>
      <p
        ref={body}
        data-bar-message
        dir="auto"
        tabIndex={all ? 0 : undefined}
        className={`whitespace-pre-wrap break-words text-[13px] leading-[18px] text-secondary ${all ? 'max-h-48 overflow-y-auto' : 'line-clamp-3'}`}
      >
        “{text}”
      </p>
      {cut && (
        <Button
          data-bar-all
          size="sm"
          variant="ghost"
          className="-my-1 -ml-2 self-start"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {sky(all ? 'Show less' : 'See all')}
        </Button>
      )}
    </>
  )
}

/** What each line of a form is, after its fields, which say their own names. */
const FORM_LINES = ['Option: {name}', 'Ticked: {name}', 'Button: {name}'] as const

/** All that a form takes when only one field was written, a line for each thing, as the page has it. */
function FormLines({ text }: { text: string }) {
  const lines = text.split('\n')
  const fields = lines.length - FORM_LINES.length
  // A name with a line break of its own leaves no telling which line is which: shown as it came.
  const known = fields > 0 && lines.slice(0, fields).every((line) => line.includes(': '))

  return (
    <p
      data-bar-message
      data-bar-form
      className="whitespace-pre-wrap break-words text-[13px] leading-[18px] text-secondary"
    >
      {lines.map((line, at) => {
        const label = known ? FORM_LINES[at - fields] : null

        return (
          line && (
            <span key={at} dir="auto" className="block">
              {label ? sky(label, { name: line }) : line}
            </span>
          )
        )
      })}
    </p>
  )
}

function answerAt(button: HTMLButtonElement | null) {
  if (!button || button.disabled || document.visibilityState !== 'visible') return null
  const bar = button.closest('[data-skyberga-bar]')
  const whole = bar?.querySelectorAll('[data-bar-form], [data-bar-files]') ?? []

  if (!bar || bar.getAttribute('data-skyberga-bar') === 'small') return null
  // What a form or a message takes along is shown whole: cut, the yes would be for less than goes.
  for (const part of whole) if (!visibleCenter(part)) return null
  for (const selector of [
    // While the person writes, the box is where the title was.
    '[data-bar-title], .skyberga-pill input',
    '[data-bar-end]',
    '[data-bar-question]',
    '[data-bar-cancel]',
  ])
    if (!visibleCenter(bar.querySelector(selector))) return null

  return visibleCenter(button)
}

export function HoldNotice({ ending, answer }: Props) {
  const button = useRef<HTMLButtonElement>(null)
  const { id, check, kind, what, to, message, files } = ending
  const seen = isSeenKind(kind) ? kind : null
  const [plain, named] = isSeenKind(kind)
    ? [SEEN_QUESTION[kind], SEEN_QUESTION[kind]]
    : QUESTION[kind]
  const [no, yes] = isSeenKind(kind) ? SEEN_ANSWERS[kind] : ANSWERS[kind]

  useEffect(() => {
    let frame: number
    let previous: { x: number; y: number; width: number; height: number } | null = null
    const painted = () => {
      const point = answerAt(button.current)
      const { innerWidth: width, innerHeight: height } = window

      if (
        point &&
        previous?.x === point.x &&
        previous.y === point.y &&
        previous.width === width &&
        previous.height === height
      ) {
        answer({ type: 'holdShown', id, check, ...point })

        return
      }
      previous = point && { ...point, width, height }
      frame = requestAnimationFrame(painted)
    }

    frame = requestAnimationFrame(painted)

    return () => cancelAnimationFrame(frame)
  }, [id, check, answer])

  useEffect(() => {
    const hide = () => answer({ type: 'holdHidden', id })

    window.addEventListener('pagehide', hide)
    document.addEventListener('visibilitychange', hide)

    return () => {
      window.removeEventListener('pagehide', hide)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [id, answer])

  return (
    <div data-bar-ending={kind} className="flex flex-col gap-1 px-3 py-2.5">
      <p
        data-bar-question
        role="alert"
        className="break-words text-[13px] font-semibold leading-[18px] text-main"
      >
        {to ? sky(named, { to }) : sky(plain)}
        {kind === 'delete' && !to && !message && (
          <span className="block text-[12px] font-normal leading-4 text-secondary">
            {sky('I could not tell what will be deleted.')}
          </span>
        )}
      </p>
      {seen && <SeenQuestion ending={ending} kind={seen} />}
      {message && what === 'form' ? (
        <FormLines text={message} />
      ) : (
        message && <MessageText key={id} text={message} />
      )}
      {message === null && (
        <p data-bar-message className="text-[13px] leading-[18px] text-secondary">
          {sky('It has a password or a code. Check it in the window.')}
        </p>
      )}
      {files && (
        <p
          data-bar-files
          dir="auto"
          className="break-words text-[13px] leading-[18px] text-secondary"
        >
          {sky('Also going: {files}', { files: files.join(', ') })}
        </p>
      )}
      <div className="mt-1 flex flex-wrap justify-end gap-2">
        <Button
          data-bar-cancel
          size="sm"
          variant="secondary"
          onClick={() => answer({ type: 'holdCancel', id })}
        >
          {sky(no)}
        </Button>
        <Button ref={button} data-bar-yes size="sm" onClick={() => answer({ type: 'holdYes', id })}>
          {sky(
            kind === 'send' &&
              what !== 'form' &&
              (what === 'message' || message !== undefined || files)
              ? 'Send message'
              : yes,
          )}
        </Button>
      </div>
    </div>
  )
}
