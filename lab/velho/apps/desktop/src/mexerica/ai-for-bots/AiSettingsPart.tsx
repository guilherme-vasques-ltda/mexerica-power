import type { ReactNode } from 'react'

export function AiSettingsPart({
  step,
  title,
  children,
}: {
  step?: string
  title: string
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="rounded-lg border border-line-control bg-surface p-4">
      {step && (
        <div className="text-[11px] font-semibold uppercase tracking-wide text-tertiary">
          {step}
        </div>
      )}
      <h3 className={`${step ? 'mt-1 ' : ''}text-[14px] font-medium text-main`}>{title}</h3>
      <div className="mt-2">{children}</div>
    </section>
  )
}
