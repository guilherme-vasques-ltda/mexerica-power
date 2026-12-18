import clsx from 'clsx'

import type { ReactNode } from 'react'

/** A titled group of settings rows, with an optional line above and under it. */
export function SettingsCard({
  title,
  tag,
  description,
  footer,
  children,
}: {
  title?: string
  tag?: ReactNode
  description?: ReactNode
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="mt-8">
      {title && (
        <h2 className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-main">
          {title}
          {tag}
        </h2>
      )}
      {description && <p className="-mt-1 mb-2 text-[12px] text-tertiary">{description}</p>}
      <div className="divide-y divide-line-control/60 rounded-xl border border-line-control/60 bg-surface/40">
        {children}
      </div>
      {footer && <p className="mt-2 text-[12px] text-tertiary">{footer}</p>}
    </section>
  )
}

/** One setting: its name and a short line on the left, its control on the right. */
export function SettingsRow({
  label,
  description,
  control,
  muted = false,
  children,
}: {
  label: string
  description?: ReactNode
  control?: ReactNode
  muted?: boolean
  children?: ReactNode
}) {
  return (
    <div className="px-4 py-3">
      <div className={clsx('flex items-center justify-between gap-4', muted && 'opacity-50')}>
        <div className="min-w-0">
          <div className="text-[13px] text-main">{label}</div>
          {description && <div className="mt-0.5 text-[12px] text-tertiary">{description}</div>}
        </div>
        {control && <div className="shrink-0">{control}</div>}
      </div>
      {children && <div className="mt-3 space-y-2">{children}</div>}
    </div>
  )
}
