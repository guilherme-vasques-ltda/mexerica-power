import { localSwitch } from '../project-workspaces/local-switch.ts'

import type { MouseEvent } from 'react'

const MAX_INLINE_CODE_LENGTH = 80
const DRAG_THRESHOLD = 3
const INTERACTIVE = 'a, button, [role="link"], [role="button"], [contenteditable]'
const inlineCodeSelection = localSwitch('mexerica.inlineCodeSelection.enabled')
const secondPress = new WeakMap<HTMLDivElement, { x: number; y: number }>()

export const inlineCodeSelectionHandlers = {
  onMouseDown({ button, clientX, clientY, currentTarget, detail }: MouseEvent<HTMLDivElement>) {
    if (button === 0 && detail === 2) secondPress.set(currentTarget, { x: clientX, y: clientY })
    else secondPress.delete(currentTarget)
  },
  onDoubleClick(event: MouseEvent<HTMLDivElement>) {
    const { currentTarget, target } = event
    const press = secondPress.get(currentTarget)

    secondPress.delete(currentTarget)
    // Chromium can emit a double-click after the second press ends in a drag.
    if (!press || Math.hypot(event.clientX - press.x, event.clientY - press.y) > DRAG_THRESHOLD)
      return
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return
    if (!(target instanceof Element) || target.closest('.message-response') !== currentTarget)
      return

    const code = target.closest('p code, li code')
    const text = code?.textContent ?? ''

    if (!code || !text.trim() || text.length > MAX_INLINE_CODE_LENGTH) return
    if (code.closest(`pre, table, blockquote, ${INTERACTIVE}`) || code.querySelector(INTERACTIVE))
      return
    if (inlineCodeSelection.read())
      currentTarget.ownerDocument.getSelection()?.selectAllChildren(code)
  },
}
