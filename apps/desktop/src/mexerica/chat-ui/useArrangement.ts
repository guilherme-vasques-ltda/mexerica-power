import { useLayoutEffect, useRef, useState } from 'react'

import { t } from '../../i18n'
import { prefersReducedMotion } from '../../lib/motion'
import { announce } from '../a11y/announce'

/** Move the same item from its previous position and restore keyboard focus after changing lanes. */
export function useArrangement(initial: number[]) {
  const root = useRef<HTMLDivElement>(null)
  const before = useRef<Map<string, DOMRect>>(new Map())
  const focusItem = useRef<string | undefined>(undefined)
  const [history, setHistory] = useState([initial])
  const positions = history[history.length - 1]
  const elements = () => root.current?.querySelectorAll<HTMLElement>('[data-place]') ?? []
  const remember = (focus?: number) => {
    focusItem.current = focus?.toString()
    if (prefersReducedMotion()) return
    for (const el of elements()) before.current.set(el.dataset.place!, el.getBoundingClientRect())
  }

  useLayoutEffect(() => {
    if (before.current.size === 0 && focusItem.current === undefined) return
    for (const el of elements()) {
      const id = el.dataset.place!
      const old = before.current.get(id)

      if (id === focusItem.current) el.focus({ preventScroll: true })
      if (!old) continue
      const now = el.getBoundingClientRect()
      const dx = old.left - now.left
      const dy = old.top - now.top

      if (dx || dy)
        el.animate?.([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], {
          duration: 300,
          easing: 'cubic-bezier(.22,.8,.2,1)',
        })
    }
    before.current.clear()
    focusItem.current = undefined
  }, [positions])

  function change(next: number[], focus: number) {
    remember(focus)
    setHistory([...history.slice(-20), next])
  }

  function undo() {
    remember()
    setHistory(history.slice(0, -1))
    announce(t('Undo'))
  }

  return { root, positions, change, undo: history.length > 1 ? undo : undefined }
}
