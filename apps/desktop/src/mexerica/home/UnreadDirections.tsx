import { ArrowDown, ArrowUp } from 'lucide-react'
import { useEffect, useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import type { RefObject } from 'react'

import { unreadTargets } from './unreadTargets'
import type { Direction } from './unreadTargets'

export function UnreadDirections({ list }: { list: RefObject<HTMLElement | null> }) {
  const [shown, setShown] = useState({ above: false, below: false })

  useEffect(() => {
    const node = list.current

    if (!node || typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined')
      return
    let frame = 0

    function measure() {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        if (!list.current) return
        const targets = unreadTargets(list.current)
        const above = Boolean(targets.above)
        const below = Boolean(targets.below)

        setShown((old) => (old.above === above && old.below === below ? old : { above, below }))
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
      window.cancelAnimationFrame(frame)
      changes.disconnect()
      resize.disconnect()
      node.removeEventListener('scroll', measure)
    }
  }, [list])

  function locate(direction: Direction) {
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
  }

  if (!shown.above && !shown.below) return null

  return (
    <div className="ms-auto flex items-center text-accent">
      {shown.above && (
        <IconButton
          size="sm"
          label={t('Previous') + ' · ' + t('Unread reply')}
          icon={<ArrowUp />}
          onClick={() => locate('above')}
        />
      )}
      {shown.below && (
        <IconButton
          size="sm"
          label={t('Next') + ' · ' + t('Unread reply')}
          icon={<ArrowDown />}
          onClick={() => locate('below')}
        />
      )}
    </div>
  )
}
