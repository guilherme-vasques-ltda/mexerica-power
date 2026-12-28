import clsx from 'clsx'

import { t } from '../../i18n'

/** Progress bar, step counter and step title of a cloud bind wizard. */
export function BindWizardHeader({
  step,
  titles,
  counter = t('Step {n} of {total}', { n: step + 1, total: titles.length }),
}: {
  step: number
  titles: readonly string[]
  counter?: string
}) {
  return (
    <div className="mb-4">
      <div className="flex items-center gap-1 mb-2">
        {titles.map((title, i) => (
          <div
            key={title}
            className={clsx(
              'h-1 flex-1 rounded-full transition-colors',
              i <= step ? 'bg-action-primary' : 'bg-surface-sunken',
            )}
          />
        ))}
      </div>
      <div className="text-[11px] text-tertiary uppercase tracking-wider">{counter}</div>
      <div className="text-[13.5px] text-main font-medium">{titles[step]}</div>
    </div>
  )
}

/** One console step per sliding page, under the progress header. */
export function BindWizardShell({
  step,
  titles,
  children,
}: {
  step: number
  titles: readonly string[]
  children: (index: number) => React.ReactNode
}) {
  return (
    <div>
      <BindWizardHeader step={step} titles={titles} />

      <div className="t-page-slide t-wizard-slide" data-page={step + 1}>
        {titles.map((title, i) => (
          <section
            key={title}
            className="t-page"
            data-page-id={i + 1}
            style={
              i === step
                ? undefined
                : ({
                    '--t-page-from-x':
                      i < step
                        ? 'calc(var(--page-slide-distance) * -1)'
                        : 'var(--page-slide-distance)',
                  } as React.CSSProperties)
            }
          >
            {children(i)}
          </section>
        ))}
      </div>
    </div>
  )
}
