import { t } from '../../i18n'

import type { BergaStep } from './step-types'

export function StepWait({
  step,
  steps,
  onFocusDependency,
}: {
  step: BergaStep
  steps: BergaStep[]
  onFocusDependency?: (index: number) => void
}) {
  const pending = step.blockedBy?.flatMap((index) => {
    const target = steps.find((candidate) => candidate.index === index)

    return target?.title &&
      ['pending', 'starting', 'running', 'waiting', 'failed'].includes(target.status)
      ? [{ index, title: target.title }]
      : []
  })
  const first = pending?.[0]

  if (!first || !pending) return null
  const count = pending.length - 1

  return (
    <button
      type="button"
      className="mt-0.5 block max-w-full cursor-pointer rounded text-start text-[12px] text-link hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
      onClick={(event) => {
        if (onFocusDependency) {
          onFocusDependency(first.index)

          return
        }
        const list = event.currentTarget.closest('ol')
        const target = list?.querySelector<HTMLElement>(
          `[data-request-step="${String(first.index)}"]`,
        )

        target?.focus()
      }}
    >
      {count
        ? t('Waiting for {title} and {count} more', { title: first.title, count })
        : t('Waiting for step {title}', { title: first.title })}
    </button>
  )
}
