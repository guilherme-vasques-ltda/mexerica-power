import { ArrowDown, ArrowUp } from 'lucide-react'
import { useEffect, useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { unreadTargets } from './unreadTargets'

import type { RefObject } from 'react'
import type { Direction } from './unreadTargets'

/** The moves still running in the list; one that repeats forever has no end to wait for. */
const movesIn = (list: HTMLElement) =>
  list
    .getAnimations({ subtree: true })
    .filter(
      (move) =>
        move.playState === 'running' &&
        Number.isFinite(Number(move.effect?.getComputedTiming().endTime)),
    )

export function UnreadDirections({ list }: { list: RefObject<HTMLElement | null> }) {
  const [shown, setShown] = useState({ above: false, below: false })

  useEffect(() => {
    const node = list.current

    if (!node || typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined')
      return
    let frame = 0
    let settling = false
    let live = true

    function measure() {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        if (!list.current) return
        const targets = unreadTargets(list.current)
        const above = Boolean(targets.above)
        const below = Boolean(targets.below)

        setShown((old) => (old.above === above && old.below === below ? old : { above, below }))
        const moves = settling ? [] : movesIn(list.current)

        if (!moves.length) return
        settling = true
        // A row on the move is measured where it is drawn, not where it stops.
        void Promise.allSettled(moves.map((move) => move.finished)).then(() => {
          settling = false
          if (live) measure()
        })
      })
    }
    const resize = new ResizeObserver(measure)

    resize.observe(node)
    const changes = new MutationObserver(measure)

    changes.observe(node, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-unread-target', 'hidden', 'aria-expanded'],
    })
    node.addEventListener('scroll', measure, { passive: true })
    measure()

    return () => {
      live = false
      window.cancelAnimationFrame(frame)
      changes.disconnect()
      resize.disconnect()
      node.removeEventListener('scroll', measure)
    }
  }, [list])

  function locate(direction: Direction, byKeyboard: boolean) {
    const node = list.current

    if (!node) return
    const row = unreadTargets(node)[direction]

    if (!row) return
    node.scrollBy({
      behavior: 'instant',
      top:
        row.getBoundingClientRect().top -
        node.getBoundingClientRect().top -
        (node.clientHeight - row.offsetHeight) / 2,
    })
    // The arrow may go away now, so the keyboard carries on from the row it found.
    if (byKeyboard)
      (row.matches('button') ? row : row.querySelector('button'))?.focus({ preventScroll: true })
  }

  if (!shown.above && !shown.below) return null

  return (
    <div className="ms-auto flex items-center text-accent">
      {shown.above && (
        <IconButton
          size="sm"
          label={t('Previous') + ' · ' + t('Unread reply')}
          icon={<ArrowUp />}
          onClick={(event) => locate('above', event.detail === 0)}
        />
      )}
      {shown.below && (
        <IconButton
          size="sm"
          label={t('Next') + ' · ' + t('Unread reply')}
          icon={<ArrowDown />}
          onClick={(event) => locate('below', event.detail === 0)}
        />
      )}
    </div>
  )
}
