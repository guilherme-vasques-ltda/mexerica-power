import { useEffect, useRef } from 'react'

import { composerOf, ownsShortcut } from '../../components/agent/panel/modelSelectorParts'

export function useModelShortcut(
  open: boolean,
  setOpen: (open: boolean) => void,
  hasModel: boolean,
) {
  const chipRef = useRef<HTMLButtonElement>(null)
  const sliderRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !event.ctrlKey ||
        !event.shiftKey ||
        event.metaKey ||
        event.altKey ||
        event.code !== 'KeyM'
      )
        return
      const chip = chipRef.current

      // ⌃⇧M again closes it, wherever focus went inside the popover.
      if (open) {
        event.preventDefault()
        setOpen(false)

        return
      }
      if (!chip?.isConnected || !ownsShortcut(chip)) return
      event.preventDefault()
      setOpen(true)
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [chipRef, open, setOpen])

  // Closing returns to the message box, so typing carries on, unless the person
  // already moved on: the runtime list opened while this menu closed lost focus
  // to it and closed again (#3862).
  const finalFocus = () => {
    const focused = document.activeElement
    // The chip counts as the menu's own: pressing it to close still returns to typing.
    const movedOn =
      focused !== null &&
      focused !== document.body &&
      !menuRef.current?.contains(focused) &&
      !chipRef.current?.contains(focused)

    return movedOn
      ? false
      : (composerOf(chipRef.current)?.querySelector<HTMLElement>('[aria-label="Message"]') ?? true)
  }

  // Start on the current model, scrolled into view and highlighted, so ↑/↓
  // move from where the user is. Base UI's Menu offers no way to set the
  // highlighted item and does not follow focus, but it highlights the item
  // the pointer moves over, so the checked row is given one such move.
  const onOpenChangeComplete = (shown: boolean) => {
    if (!shown) return
    const checked = menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')

    if (!checked) {
      if (!hasModel) sliderRef.current?.focus()

      return
    }
    checked.focus()
    checked.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))
  }

  return { chipRef, menuRef, sliderRef, finalFocus, onOpenChangeComplete }
}
