import { X } from 'lucide-react'
import { useId, useLayoutEffect, useRef } from 'react'

import { t } from '../../i18n'

import type { ReactNode, SubmitEvent } from 'react'

export function Panel({
  title,
  children,
  actions,
  close,
  busy,
  submit,
  side = false,
}: {
  side?: boolean
  title: string
  children: ReactNode
  actions: ReactNode
  close: () => void
  busy: boolean
  submit: (event: SubmitEvent<HTMLFormElement>) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()

  useLayoutEffect(() => {
    const element = dialog.current

    if (!element) return
    const opener = document.activeElement

    if (side) element.show()
    else element.showModal()
    element.querySelector<HTMLElement>('[data-task-focus]')?.focus()

    return () => {
      element.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [side])

  return (
    <dialog
      ref={dialog}
      className={side ? 'personal-task-dialog personal-task-detail' : 'personal-task-dialog'}
      aria-labelledby={heading}
      onKeyDown={(event) => {
        if (!side || event.key !== 'Escape') return
        event.preventDefault()
        if (!busy) close()
      }}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <form onSubmit={submit} aria-busy={busy}>
        <header>
          <h2 id={heading}>{title}</h2>
          <button type="button" onClick={close} disabled={busy} aria-label={t('Close')}>
            <X size={18} />
          </button>
        </header>
        {children}
        <footer>{actions}</footer>
      </form>
    </dialog>
  )
}
