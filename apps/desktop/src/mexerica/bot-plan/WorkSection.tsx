import { Collapsible } from '@base-ui/react/collapsible'
import clsx from 'clsx'
import { ChevronRight } from 'lucide-react'

import { LoadingText } from '../../components/agent/panel/partChrome'
import { SummarySection } from '../../components/agent/summary/SummarySection'
import { t } from '../../i18n'

import { statusLabel, summaryLabel, voucherDetail, voucherLabel, workStateLabel } from './labels'
import { planProgress } from './plan'
import { PLAN_ICONS, VOUCHER_ICONS } from './planIcons'

import type { LiveLine } from './liveLine'
import type { PlanItem } from './plan'
import type { WorkView } from './workModel'
import type { ReactNode } from 'react'

const rowClass =
  'flex w-full min-w-0 items-start gap-2 rounded-md px-1.5 py-1 -mx-1.5 text-start text-[13px] leading-5 transition-colors hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-line-focus motion-reduce:transition-none'

function StepRow({ item, onOpen }: { item: PlanItem; onOpen: (item: PlanItem) => void }) {
  const finished = item.status === 'completed'
  const { Icon, className } = finished
    ? VOUCHER_ICONS[item.checked ? 'app' : 'bot']
    : PLAN_ICONS[item.status]
  const past = finished || item.status === 'dropped'
  const side = finished ? voucherLabel(item.checked) : statusLabel(item.status)
  const go = t('Show in the conversation')

  return (
    <li className="flex">
      <button
        type="button"
        title={finished ? `${voucherDetail(item.checked)}\n${go}` : go}
        onClick={() => onOpen(item)}
        className={rowClass}
      >
        <Icon aria-hidden className={clsx('mt-[3px] size-3.5 shrink-0', className)} />
        <span
          className={clsx(
            'min-w-0 flex-1 [overflow-wrap:anywhere]',
            past ? 'text-secondary' : 'text-main',
            item.status === 'dropped' && 'line-through',
            item.status === 'in_progress' && 'font-medium',
          )}
        >
          {item.text}
        </span>
        <span className={past ? 'shrink-0 text-[11px] leading-5 text-tertiary' : 'sr-only'}>
          {side}
        </span>
      </button>
    </li>
  )
}

function Steps({ items, onOpen }: { items: PlanItem[]; onOpen: (item: PlanItem) => void }) {
  return (
    <ol className="flex flex-col">
      {items.map((item, index) => (
        <StepRow key={`${String(index)}:${item.text}`} item={item} onOpen={onOpen} />
      ))}
    </ol>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title}>
      <p className="text-[12px] leading-5 text-tertiary">{title}</p>
      {children}
    </div>
  )
}

/** What runs this moment, under the step it is for. */
function Live({ line }: { line: LiveLine }) {
  return (
    <div className="ps-[22px] text-[12px] leading-5 text-secondary" data-work-live="">
      <LoadingText className="text-[12px]">{line.text}</LoadingText>
      {line.command && (
        <p title={line.command} className="truncate font-mono text-[11px] text-tertiary">
          {line.command}
        </p>
      )}
    </div>
  )
}

export function WorkSection({
  view,
  line,
  onOpen,
}: {
  view: WorkView
  line: LiveLine
  onOpen: (item: PlanItem) => void
}) {
  const working = view.state === 'working'
  const { actions } = view

  return (
    <SummarySection
      title={t('Progress|work-section')}
      header={
        <p className="pt-0.5 text-[12px] leading-4 text-tertiary">
          {workStateLabel(view.state)}
          {(view.total > 0 || view.partial) &&
            ` · ${summaryLabel(planProgress([...view.done, ...view.now, ...view.next], view.partial))}`}
          {actions !== undefined &&
            ` · ${actions === 1 ? t('1 step so far') : t('{count} steps so far', { count: actions })}`}
          {view.earlier && <span className="block">{t('From an earlier reply')}</span>}
        </p>
      }
    >
      <div className="flex flex-col gap-2">
        {view.done.length > 0 && (
          <Collapsible.Root>
            <Collapsible.Trigger className={clsx(rowClass, 'group items-center text-secondary')}>
              <ChevronRight
                aria-hidden
                className="size-3.5 shrink-0 text-tertiary transition-transform group-data-[panel-open]:rotate-90 motion-reduce:transition-none rtl:-scale-x-100"
              />
              {t('Done ({count})', { count: view.doneCount })}
            </Collapsible.Trigger>
            <Collapsible.Panel className="t-acc-collapsible">
              <Steps items={view.done} onOpen={onOpen} />
            </Collapsible.Panel>
          </Collapsible.Root>
        )}
        {(view.now.length > 0 || working) && (
          <Group title={t('Now')}>
            <Steps items={view.now} onOpen={onOpen} />
            {working && <Live line={line} />}
          </Group>
        )}
        {view.next.length > 0 && (
          <Group title={t('Next|steps')}>
            <Steps items={view.next} onOpen={onOpen} />
          </Group>
        )}
      </div>
    </SummarySection>
  )
}
