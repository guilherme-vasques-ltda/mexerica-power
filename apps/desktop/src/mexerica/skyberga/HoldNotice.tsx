// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef } from 'react'
import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'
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

function answerAt(button: HTMLButtonElement | null) {
  if (!button || button.disabled || document.visibilityState !== 'visible') return null
  const bar = button.closest('[data-skyberga-bar]')

  if (!bar || bar.getAttribute('data-skyberga-bar') === 'small') return null
  for (const selector of [
    '[data-bar-title]',
    '[data-bar-end]',
    '[data-bar-action="pause"]',
    '[data-bar-question]',
    '[data-bar-cancel]',
  ])
    if (!visibleCenter(bar.querySelector(selector))) return null

  return visibleCenter(button)
}

export function HoldNotice({ ending, answer }: Props) {
  const button = useRef<HTMLButtonElement>(null)
  const { id, check, kind, to } = ending
  const [plain, named] = QUESTION[kind]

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
    <div
      data-bar-ending={kind}
      className="flex items-center gap-3 border-t border-line-control px-3 py-2"
    >
      <p
        data-bar-question
        role="alert"
        className="min-w-0 flex-1 break-words text-[13px] font-semibold leading-[18px] text-main"
      >
        {to ? sky(named, { to }) : sky(plain)}
        {kind === 'delete' && !to && (
          <span className="block text-[12px] font-normal leading-4 text-secondary">
            {sky('I could not tell what will be deleted.')}
          </span>
        )}
      </p>
      <div className="flex shrink-0 gap-2">
        <Button
          data-bar-cancel
          size="sm"
          variant="secondary"
          onClick={() => answer({ type: 'holdCancel', id })}
        >
          {sky('No')}
        </Button>
        <Button ref={button} data-bar-yes size="sm" onClick={() => answer({ type: 'holdYes', id })}>
          {sky('Yes')}
        </Button>
      </div>
    </div>
  )
}
