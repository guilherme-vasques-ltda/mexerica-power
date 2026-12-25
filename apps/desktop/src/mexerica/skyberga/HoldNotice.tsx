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

function cancelAt(button: HTMLButtonElement | null) {
  if (!button || button.disabled || document.visibilityState !== 'visible') return null
  const bar = button.closest('[data-skyberga-bar]')

  if (!bar || bar.getAttribute('data-skyberga-bar') === 'small') return null
  for (const selector of [
    '[data-bar-title]',
    '[data-bar-end]',
    '[data-bar-action="pause"]',
    '[data-bar-time]',
  ])
    if (!visibleCenter(bar.querySelector(selector))) return null
  const target = bar.querySelector('[data-bar-destination]')

  return target && !visibleCenter(target) ? null : visibleCenter(button)
}

export function HoldNotice({ ending, answer }: Props) {
  const button = useRef<HTMLButtonElement>(null)
  const { id, check, kind, seconds, to } = ending
  const cancel = () => answer({ type: 'holdCancel', id })

  useEffect(() => {
    let frame: number
    let previous: { x: number; y: number; width: number; height: number } | null = null
    const painted = () => {
      const point = cancelAt(button.current)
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
      <div className="min-w-0 flex-1 text-[13px] leading-[18px]">
        <p
          data-bar-time
          role="timer"
          aria-live="polite"
          className="font-semibold tabular-nums text-main"
        >
          {sky(kind === 'send' ? 'Sending in {seconds} s' : 'Deleting permanently in {seconds} s', {
            seconds,
          })}
        </p>
        {to && (
          <p data-bar-destination className="break-words text-secondary">
            <bdi>{to}</bdi>
          </p>
        )}
      </div>
      <Button
        ref={button}
        data-bar-cancel
        size="sm"
        variant="secondary"
        className="shrink-0"
        onPointerDown={(event) => {
          if (event.button === 0) cancel()
        }}
        onClick={cancel}
      >
        {sky('Cancel')}
      </Button>
    </div>
  )
}
