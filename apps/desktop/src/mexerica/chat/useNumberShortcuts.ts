import { useEffect, useRef } from 'react'

import { isMac } from '../../lib/platform'

import { claimNumberShortcuts, numberShortcutIndex, tabShortcutIndex } from './modelNumberShortcut'

import type { KeyboardEvent } from 'react'

/** ⌘1…⌘9 pick the first visible models while the list is shown, in the page and in the app. */
export function useNumberShortcuts(
  enabled: boolean,
  visible: readonly string[],
  pick: (value: string) => void,
) {
  const latest = useRef({ visible, pick })

  useEffect(() => {
    latest.current = { visible, pick }
  })
  const choose = (index: number | null) => {
    const value = index === null ? undefined : latest.current.visible[index]

    if (value !== undefined) latest.current.pick(value)

    return value !== undefined
  }

  useEffect(() => {
    if (!enabled) return
    const release = claimNumberShortcuts()
    const off = window.api?.onAppShortcut?.((action) => {
      const index = tabShortcutIndex(action)
      const value = index === null ? undefined : latest.current.visible[index]

      if (value !== undefined) latest.current.pick(value)
    })

    return () => {
      release()
      off?.()
    }
  }, [enabled])

  return (event: KeyboardEvent) => {
    if (choose(numberShortcutIndex(event, isMac))) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
}
