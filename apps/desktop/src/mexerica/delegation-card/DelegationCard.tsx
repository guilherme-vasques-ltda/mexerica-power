import { ChevronRight } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { approxUsd } from '../voice/cost'

import { measuredCost, partStatusOf } from './delegation'
import { DelegationPart } from './DelegationPart'
import { ProgressWheel } from './ProgressWheel'

import type { BergaRequest } from '../berga/contract'
import type { RequestStops } from '../berga/useRequestStops'
import type { PartStatus } from './delegation'

function progress(done: number, total: number): string {
  if (done === total) return t('All done|request')

  return done === 1
    ? t('1 of {total} completed', { total })
    : t('{done} of {total} completed', { done, total })
}

function Summary({ request, statuses }: { request: BergaRequest; statuses: PartStatus[] }) {
  const total = statuses.length
  const count = (status: PartStatus) => statuses.filter((one) => one === status).length
  const done = count('done')
  const waiting = count('waiting')
  const failed = count('failed')
  const running = count('running')
  const cost = measuredCost(request)
  const facts = [
    { key: 'done', text: progress(done, total) },
    waiting > 0 && {
      key: 'waiting',
      tone: 'font-semibold text-status-attention',
      text:
        waiting === 1
          ? t('1 waiting for you|project')
          : t('{n} waiting for you|project', { n: waiting }),
    },
    failed > 0 && {
      key: 'failed',
      tone: 'font-semibold text-status-danger',
      text: failed === 1 ? t('1 failed') : t('{count} failed', { count: failed }),
    },
    running > 0 && { key: 'running', text: t('{count} running', { count: running }) },
    cost !== undefined && { key: 'cost', text: approxUsd(cost) },
  ].filter((fact) => fact !== false)

  return (
    <p
      role="status"
      className="min-w-0 grow basis-full text-[13px] tabular-nums text-secondary @[30rem]:basis-0"
    >
      {facts.map((fact, index) => (
        <span key={fact.key}>
          {index > 0 && ' · '}
          <span className={fact.tone}>{fact.text}</span>
        </span>
      ))}
    </p>
  )
}

/** A request split into parts: what each one is doing, who does it and how far it all is. */
export function DelegationCard({
  request,
  botName,
  onOpenWork,
  onOpenTower,
  stops,
}: {
  request: BergaRequest
  botName: (botId: string) => string | undefined
  onOpenWork?: (sessionId: string) => void
  onOpenTower?: () => void
  /** Only while the Control tower still lists the request. */
  stops?: RequestStops
}) {
  const titleId = useId()
  const statuses = request.steps.map(partStatusOf)

  return (
    <section
      aria-labelledby={titleId}
      data-delegation-card=""
      className="@container my-1 rounded-xl border border-line-control bg-surface-raised p-2"
    >
      <div className="flex items-center gap-3 px-2 pt-1.5 pb-2">
        <ProgressWheel statuses={statuses} />
        <h3 id={titleId} className="min-w-0 break-words text-[15px] font-semibold text-main">
          {request.title || t('Untitled')}
        </h3>
      </div>
      <ol>
        {request.steps.map((step, index) => (
          <DelegationPart
            key={`${String(index)}-${step.title}`}
            step={step}
            steps={request.steps}
            botName={botName(step.botId)}
            onOpen={onOpenWork}
            stops={stops}
          />
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-2 pt-2 pb-1">
        <Summary request={request} statuses={statuses} />
        {stops?.onStopAll && (
          <Button size="sm" variant="ghost" onClick={stops.onStopAll}>
            {t('Stop all|tasks')}
          </Button>
        )}
        {onOpenTower && (
          <Button size="sm" variant="secondary" onClick={onOpenTower}>
            {t('Open Control tower')}
            <ChevronRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </Button>
        )}
      </div>
      {stops?.all && <div className="mt-1">{stops.all}</div>}
    </section>
  )
}
