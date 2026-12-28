import type { ReactNode } from 'react'

/** One numbered step of a connect screen. */
export function ConnectStep({
  n,
  title,
  children,
}: {
  n: number
  title: string
  children?: ReactNode
}) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-surface-sunken text-[12px] font-semibold text-main"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-[13px] font-medium text-main">{title}</p>
        {children}
      </div>
    </li>
  )
}
