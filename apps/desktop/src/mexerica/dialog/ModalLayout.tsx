import clsx from 'clsx'

import type { ReactNode } from 'react'

/**
 * The parts every dialog body and footer use, so no dialog has to remember its
 * own margins. `Modal` draws the frame and the header; these keep the content
 * 20px from each side and line the actions up at the bottom right.
 */
export const MODAL_BODY_CLASS = 'px-5 pb-2 text-[13px] text-primary'
export const MODAL_FOOTER_CLASS = 'flex items-center justify-end gap-2 px-5 py-4'

export function ModalBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx(MODAL_BODY_CLASS, className)}>{children}</div>
}

/** Actions at the bottom right, secondary before primary. `status` sits on the left
 *  (a spinner, a count, the reason the primary action is off). */
export function ModalFooter({ children, status }: { children: ReactNode; status?: ReactNode }) {
  return (
    <div className={MODAL_FOOTER_CLASS}>
      {status != null && (
        <div className="mr-auto flex min-w-0 items-center gap-2 text-[12px] text-tertiary">
          {status}
        </div>
      )}
      {children}
    </div>
  )
}

/** A dialog with nothing to act on says so in a sentence, instead of an empty list. */
export function ModalEmpty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div role="status" className="flex flex-col items-center gap-1 py-6 text-center">
      <p className="text-[14px] font-medium text-primary">{title}</p>
      {children != null && (
        <p className="max-w-sm text-[12.5px] leading-5 text-secondary">{children}</p>
      )}
    </div>
  )
}
