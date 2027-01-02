// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { ReactNode } from 'react'

/** The box of a list of things the person keeps in Settings › Skyberga. */
export const LIST_BOX = 'rounded-xl border border-line-control/60 bg-surface/40'

/** That list with nothing in it. */
export function Empty({
  title,
  hint,
  children,
}: {
  title: string
  hint: string
  children?: ReactNode
}) {
  return (
    <div className={`flex items-center justify-between gap-4 px-4 py-3 ${LIST_BOX}`}>
      <div>
        <div className="text-[13px] text-main">{title}</div>
        <div className="mt-0.5 text-[12px] text-tertiary">{hint}</div>
      </div>
      {children}
    </div>
  )
}
