// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { MoreHorizontal } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../ui/menu'

import type { ReactNode } from 'react'

const POPUP_OPEN = '[data-popup-open]'
const NON_POPUP_FALLBACK_MS = 150

type OverflowItem = {
  id: string
  label: string
  disabled: boolean
  element: HTMLElement
}

function hasOpenPopup(control: HTMLElement): boolean {
  return control.matches(POPUP_OPEN) || control.querySelector(POPUP_OPEN) !== null
}

function controlLabel(control: HTMLElement): string {
  const aria = control.getAttribute('aria-label')?.trim()

  if (aria) return aria
  const title = control.getAttribute('title')?.trim()

  if (title) return title
  const text = control.textContent.trim()

  return text || t('More')
}

function isControlDisabled(control: HTMLElement): boolean {
  return control.matches(':disabled') || control.getAttribute('aria-disabled') === 'true'
}

function sameOverflow(prev: OverflowItem[], next: OverflowItem[]): boolean {
  return (
    prev.length === next.length &&
    prev.every(
      (item, index) =>
        item.element === next[index]?.element &&
        item.label === next[index]?.label &&
        item.disabled === next[index]?.disabled,
    )
  )
}

function layoutControls(row: HTMLDivElement, activeControl: HTMLElement | null): OverflowItem[] {
  // An open menu adds focus guards and a portal anchor to the row; only the controls count.
  const controls = [...row.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && !child.matches('[data-base-ui-focus-guard], [aria-owns]'),
  )
  const keep = controls.find((control) => control.matches('[data-keep]'))
  const before = keep ? controls.slice(0, controls.indexOf(keep)) : []

  for (const control of before) control.style.display = ''
  if (controls.length === 0 || controls[0].offsetHeight === 0) {
    for (const control of controls) control.inert = false

    return []
  }
  const first = controls[0]
  // Controls on the first line differ in height by a few pixels; the hidden line starts a full row lower.
  const nextLine = first.offsetTop + first.offsetHeight

  for (const control of before.toReversed()) {
    if (control === activeControl) continue
    if (keep && keep.offsetTop >= nextLine) control.style.display = 'none'
  }
  for (const control of controls)
    control.inert = control === activeControl ? false : control.offsetTop >= nextLine
  // A menu whose trigger just dropped out has nothing to anchor to or return focus to.
  const activePopupOpen = activeControl !== null && hasOpenPopup(activeControl)

  if (
    !activePopupOpen &&
    controls.some(
      (control) =>
        control !== activeControl &&
        (control.inert || !control.offsetParent) &&
        hasOpenPopup(control),
    )
  )
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))

  return controls
    .filter(
      (control) =>
        (control.style.display === 'none' || control.inert) &&
        !control.classList.contains('invisible'),
    )
    .map((control, index) => ({
      id: `${String(index)}:${controlLabel(control)}`,
      label: controlLabel(control),
      disabled: isControlDisabled(control),
      element: control,
    }))
}

/**
 * The footer's secondary controls on one row. A control that does not fit wraps whole onto a second
 * line the row never shows, is made inert there so keyboard focus cannot land on it, and is
 * surfaced in a `⋯` overflow menu so narrow split panes never lose tools silently. A `data-keep`
 * control outranks those before it: they leave, nearest first, until it fits.
 */
export function ComposerTools({ children }: { children: ReactNode }) {
  const rowRef = useRef<HTMLDivElement>(null)
  const activeOverflowRef = useRef<HTMLElement | null>(null)
  const activateRafRef = useRef<number | null>(null)
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const popupObserverRef = useRef<MutationObserver | null>(null)
  const [overflowItems, setOverflowItems] = useState<OverflowItem[]>([])
  const [menuOpen, setMenuOpen] = useState(false)

  const cleanupActiveOverflow = useCallback(() => {
    if (activateRafRef.current !== null) {
      cancelAnimationFrame(activateRafRef.current)
      activateRafRef.current = null
    }
    if (fallbackTimerRef.current !== null) {
      clearTimeout(fallbackTimerRef.current)
      fallbackTimerRef.current = null
    }
    if (popupObserverRef.current !== null) {
      popupObserverRef.current.disconnect()
      popupObserverRef.current = null
    }
    activeOverflowRef.current = null
  }, [])

  useEffect(() => cleanupActiveOverflow, [cleanupActiveOverflow])

  const measure = useCallback(() => {
    const row = rowRef.current

    if (!row) return
    const collapsed = layoutControls(row, activeOverflowRef.current)

    setOverflowItems((prev) => (sameOverflow(prev, collapsed) ? prev : collapsed))
  }, [])

  useLayoutEffect(() => {
    const row = rowRef.current

    if (!row) return
    let active = true
    const observer = new ResizeObserver(measure)

    observer.observe(row)
    for (const child of row.children) observer.observe(child)
    const initial = layoutControls(row, activeOverflowRef.current)

    queueMicrotask(() => {
      if (active) setOverflowItems((prev) => (sameOverflow(prev, initial) ? prev : initial))
    })

    return () => {
      active = false
      observer.disconnect()
    }
  }, [children, measure])

  const finishOverflow = useCallback(() => {
    cleanupActiveOverflow()
    measure()
  }, [cleanupActiveOverflow, measure])

  const activateOverflowControl = (control: HTMLElement) => {
    setMenuOpen(false)
    const prev = activeOverflowRef.current

    cleanupActiveOverflow()
    if (prev && prev !== control) measure()
    activeOverflowRef.current = control
    control.inert = false
    if (control.style.display === 'none') control.style.display = ''

    activateRafRef.current = requestAnimationFrame(() => {
      activateRafRef.current = null
      if (!control.isConnected) {
        finishOverflow()

        return
      }
      control.inert = false
      if (control.style.display === 'none') control.style.display = ''

      const state = { opened: false }
      const checkPopup = () => {
        if (hasOpenPopup(control)) {
          state.opened = true
          if (fallbackTimerRef.current !== null) {
            clearTimeout(fallbackTimerRef.current)
            fallbackTimerRef.current = null
          }

          return true
        }
        if (state.opened) finishOverflow()

        return false
      }

      const observer = new MutationObserver(checkPopup)

      popupObserverRef.current = observer
      observer.observe(control, {
        attributes: true,
        subtree: true,
        attributeFilter: ['data-popup-open'],
      })

      control.click()

      if (!checkPopup()) {
        fallbackTimerRef.current = setTimeout(() => {
          fallbackTimerRef.current = null
          if (!checkPopup() && !state.opened) finishOverflow()
        }, NON_POPUP_FALLBACK_MS)
      }
    })
  }

  return (
    <div className="flex min-w-[4.25rem] flex-1 items-center gap-0.5">
      <div
        ref={rowRef}
        className="-my-3 flex h-14 min-w-0 flex-1 flex-wrap content-start items-center gap-x-0.5 gap-y-6 overflow-hidden py-3 @[320px]:gap-x-1"
      >
        {children}
      </div>
      {overflowItems.length > 0 && (
        <Menu open={menuOpen} onOpenChange={setMenuOpen}>
          <MenuTrigger
            type="button"
            data-composer-overflow=""
            aria-label={t('More actions')}
            title={t('More actions')}
            className={clsx(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-secondary transition-colors',
              'hover:bg-state-hover hover:text-main data-[popup-open]:bg-state-selected data-[popup-open]:text-main',
            )}
          >
            <MoreHorizontal className="h-4 w-4" strokeWidth={2} />
          </MenuTrigger>
          <MenuContent side="top" align="end" className="w-52">
            {overflowItems.map((item) => (
              <MenuItem
                key={item.id}
                disabled={item.disabled}
                onClick={() => activateOverflowControl(item.element)}
              >
                <span className="truncate">{item.label}</span>
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      )}
    </div>
  )
}
