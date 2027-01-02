import clsx from 'clsx'
import { Children, useContext } from 'react'

import { FoldedSection } from '../bot-settings/FoldedSection'
import { SectionFold } from '../bot-settings/section-fold'

import { isFound, ONLY_FOUND, SettingsFind } from './settings-find.ts'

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
  const fold = useContext(SectionFold)
  const find = useContext(SettingsFind)

  if (fold && title)
    return (
      <FoldedSection title={title} tag={tag} start={fold} flush>
        {description && <p className="px-4 pb-2 text-[12px] text-tertiary">{description}</p>}
        <div className="divide-y divide-line-control/60 border-t border-line-control/60">
          {children}
        </div>
        {footer && <p className="px-4 pt-2 text-[12px] text-tertiary">{footer}</p>}
      </FoldedSection>
    )

  // Found by its name, the card comes whole.
  if (find !== null && isFound(find, title, description, footer))
    return (
      <div data-found>
        <SettingsFind.Provider value={null}>
          <SettingsCard {...{ title, tag, description, footer }}>{children}</SettingsCard>
        </SettingsFind.Provider>
      </div>
    )

  return (
    <section className={clsx('mt-8', find !== null && ONLY_FOUND)}>
      {title && (
        <h2 className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold text-main">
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

/** One setting: its name and a short line on the left, its control on the right, or under them when narrow. */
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
  const find = useContext(SettingsFind)

  if (!isFound(find, label, description)) return null

  return (
    <div className="px-4 py-3" data-found={find === null ? undefined : true}>
      <div
        className={clsx(
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-2',
          muted && 'opacity-50',
        )}
      >
        <div className="min-w-0 flex-1 basis-36">
          <div className="text-[13px] text-main">{label}</div>
          {description && <div className="mt-0.5 text-[12px] text-tertiary">{description}</div>}
        </div>
        {control && <div className="shrink-0">{control}</div>}
      </div>
      {Children.toArray(children).length > 0 && <div className="mt-3 space-y-2">{children}</div>}
    </div>
  )
}

/** A smaller choice inside a setting: its name, and its control beside it or under it when narrow. */
export function SettingsSubRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <span className="min-w-0 flex-1 basis-32 text-[12px] text-secondary">{label}</span>
      {children}
    </div>
  )
}
