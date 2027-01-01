import clsx from 'clsx'
import { Pencil, SquareDashedMousePointer } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { t } from '../../i18n'

import type { usePageComments } from '../prototypes/usePageComments'

/** Comment on an element, or draw on a photo of the visible area. One at a time. */
export function PageMarkButtons({
  comments,
  disabled,
  buttonClass,
  compact = false,
}: {
  comments: ReturnType<typeof usePageComments>
  disabled: boolean
  buttonClass: string
  /** A narrow toolbar keeps commenting in its menu, and shows its button only while on. */
  compact?: boolean
}) {
  const { active, drawing, toggle, draw } = comments
  const button = useRef<HTMLButtonElement>(null)
  const drew = useRef(false)

  useEffect(() => {
    if (drew.current && !drawing && document.activeElement === document.body)
      button.current?.focus()
    drew.current = drawing
  }, [drawing])

  const className = (pressed: boolean) =>
    clsx(
      buttonClass,
      'outline-none focus-visible:ring-1 focus-visible:ring-line-focus',
      pressed &&
        '!bg-state-selected !text-primary ring-1 ring-inset ring-line-focus hover:!bg-state-selected',
    )

  return (
    <>
      {(!compact || (active && !drawing)) && (
        <button
          type="button"
          className={clsx(className(active && !drawing), 'ms-1')}
          disabled={disabled || drawing}
          onClick={toggle}
          aria-pressed={active && !drawing}
          aria-label={t('Comment on the page')}
          title={t('Comment on the page')}
        >
          <SquareDashedMousePointer className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
      <button
        ref={button}
        type="button"
        className={clsx(className(drawing), compact && 'ms-1')}
        disabled={disabled || active}
        onClick={() => void draw()}
        aria-pressed={drawing}
        aria-label={t('Draw on the page')}
        title={t('Draw on the page')}
      >
        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </>
  )
}
