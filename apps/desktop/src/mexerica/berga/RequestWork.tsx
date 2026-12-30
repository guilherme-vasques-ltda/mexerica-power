import { ArrowDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { requestDeliveries } from './delivery-model'
import { useDeliveryFocus } from './useDeliveryFocus'

import type { BergaRequest } from './contract'
import type { RequestDelivery, RequestStep } from './delivery-model'
import type { ReactNode } from 'react'

function deliveryName(group: RequestDelivery, groups: RequestDelivery[]) {
  if (!group.ordinal) return group.name || t('Untitled')
  const ordinal = t('Delivery {number}', { number: group.ordinal })

  if (!group.name) return ordinal

  return groups.some((other) => other !== group && other.name === group.name)
    ? `${group.name} · ${ordinal}`
    : group.name
}

function deliveryStatus(group: RequestDelivery) {
  switch (group.state) {
    case 'attention':
      return t('Needs you')
    case 'review':
      return t('Ready for review|berga')
    case 'paused':
      return t('Paused')
    case 'working':
      return t('In progress')
    case 'done':
      return t('Delivered')
    case 'incomplete':
      return t('Incomplete|outcome')
  }
}

function visibleSteps(group: RequestDelivery) {
  return [...group.current, ...group.actionable].sort((a, b) => a.index - b.index)
}

export function RequestWork({
  request,
  identity,
  focusEnabled,
  autoFocus = true,
  renderStep,
}: {
  request: BergaRequest
  identity: string
  focusEnabled: boolean
  autoFocus?: boolean
  renderStep: (
    entry: RequestStep,
    current: boolean,
    onFocusDependency?: (index: number) => void,
  ) => ReactNode
}) {
  const titleId = useId()
  const [selection, setSelection] = useState<string>()
  const groups = requestDeliveries(request)
  const selected = groups.length === 1 ? groups[0] : groups.find(({ key }) => key === selection)
  const position = selected ? groups.indexOf(selected) : -1
  const multiple = groups.length > 1
  const listing = multiple && !selected
  const steps = listing
    ? []
    : selected
      ? visibleSteps(selected)
      : request.steps.map((step, index) => ({ step, index }))
  const initialStep = useRef<number | undefined>(undefined)
  const focus = useDeliveryFocus(
    `${identity}:${selected?.key ?? ''}`,
    focusEnabled,
    steps,
    initialStep,
    autoFocus,
  )

  function focusDependency(stepIndex: number) {
    const index = request.steps.findIndex((step) => step.index === stepIndex)
    const here = steps.find((entry) => entry.index === index)

    if (here) {
      focus.goToStep(index)

      return
    }
    const next = groups.find((group) => visibleSteps(group).some((entry) => entry.index === index))

    if (next) {
      initialStep.current = index
      setSelection(next.key)
    }
  }
  const onFocusDependency = focusEnabled && groups.length ? focusDependency : undefined

  return (
    <section
      ref={focus.region}
      onFocusCapture={(event) => focus.remember(event.target)}
      tabIndex={focusEnabled ? -1 : undefined}
      aria-labelledby={titleId}
      className="rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !multiple || !selection || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        setSelection(undefined)
      }}
    >
      {selected && multiple && (
        <nav aria-label={t('Deliveries')} className="mb-3 flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="me-auto"
            onClick={() => setSelection(undefined)}
          >
            {t('All deliveries')}
          </Button>
          <IconButton
            size="sm"
            label={t('Previous delivery')}
            icon={<ChevronLeft aria-hidden className="rtl:rotate-180" />}
            disabled={position <= 0}
            onClick={() => setSelection(groups[position - 1]?.key)}
          />
          <IconButton
            size="sm"
            label={t('Next delivery')}
            icon={<ChevronRight aria-hidden className="rtl:rotate-180" />}
            disabled={position === groups.length - 1}
            onClick={() => setSelection(groups[position + 1]?.key)}
          />
        </nav>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={titleId} className="text-[13px] font-semibold text-primary">
          {selected ? deliveryName(selected, groups) : listing ? t('Deliveries') : t('Steps')}
        </h3>
        {focus.hasPending && (
          <Button variant="ghost" size="sm" onClick={focus.goToPending}>
            <ArrowDown aria-hidden className="size-3.5" />
            {t('Go to pending step')}
          </Button>
        )}
      </div>
      {selected && (
        <p className="mt-1 text-xs text-secondary">
          {deliveryStatus(selected)} ·{' '}
          {t('{done} of {total} steps', { done: selected.done, total: selected.current.length })}
        </p>
      )}
      {listing ? (
        <ul className="mt-2 flex flex-col gap-1">
          {groups.map((group) => (
            <li key={group.key}>
              <Button
                variant="ghost"
                size="sm"
                className="h-auto min-h-8 w-full justify-between gap-3 py-1.5 text-start whitespace-normal"
                onClick={() => setSelection(group.key)}
              >
                <span className="min-w-0 break-words">{deliveryName(group, groups)}</span>
                <span className="text-end text-xs text-secondary">
                  {deliveryStatus(group)} ·{' '}
                  {t('{done} of {total} steps', { done: group.done, total: group.current.length })}
                </span>
                <ChevronRight aria-hidden className="size-3.5 shrink-0 rtl:rotate-180" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <ol className="mt-3 flex flex-col divide-y divide-line-control/60">
          {steps.map((entry) => renderStep(entry, focusEnabled, onFocusDependency))}
        </ol>
      )}
      {selected && selected.previous.length > 0 && (
        <details className="mt-4 text-xs text-secondary">
          <summary className="cursor-pointer rounded focus-visible:ring-2 focus-visible:ring-line-focus">
            {t('How it was done')}
          </summary>
          <ol className="mt-2 flex flex-col divide-y divide-line-control/60">
            {selected.previous.map((entry) => renderStep(entry, false, onFocusDependency))}
          </ol>
        </details>
      )}
    </section>
  )
}
