import { useMutation } from '@tanstack/react-query'
import { ArrowLeft, MessageSquare, X } from 'lucide-react'
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { stopRequest } from './client'
import { anyStatusLabel, deliveryLabel, shortTime, statusLabel, stepReason } from './labels'
import { StatusIcon } from './StatusIcon'
import { stepProgress } from './tower-model'

import type { BergaRequest } from './contract'
import type { TowerRow } from './tower-model'
import type { ReactNode } from 'react'

type Common = {
  botName: (botId: string) => string | undefined
  onClose: () => void
  onOpenSession: (sessionId: string) => void
  onAskBerga: () => void
}

function Header({
  status,
  label,
  onClose,
}: {
  status: string
  label: string
  onClose: () => void
}) {
  return (
    <div className="flex items-center gap-2">
      <IconButton
        label={t('Back to the list')}
        icon={<ArrowLeft aria-hidden />}
        onClick={onClose}
        className="@[56rem]:hidden"
      />
      <span className="inline-flex items-center gap-1.5 rounded-md bg-surface-sunken px-2 py-0.5 text-[12px] font-medium text-primary">
        <StatusIcon status={status} />
        {label}
      </span>
      <span className="flex-1" />
      <IconButton
        label={t('Close details')}
        icon={<X aria-hidden />}
        onClick={onClose}
        className="hidden @[56rem]:inline-flex"
      />
    </div>
  )
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-2 py-1 text-[12.5px]">
      <dt className="text-secondary">{term}</dt>
      <dd className="min-w-0 break-words text-primary">{children}</dd>
    </div>
  )
}

function ReportCard({ row }: { row: TowerRow }) {
  return (
    <section
      aria-label={t('Latest report')}
      className="rounded-lg border border-line-control/70 bg-surface-raised p-3"
    >
      <h3 className="text-[12px] font-semibold text-secondary">
        {t('Latest report')}
        {row.reportedAt && (
          <span className="font-normal text-tertiary"> · {shortTime(row.reportedAt)}</span>
        )}
      </h3>
      <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-primary">
        {row.summary}
      </p>
    </section>
  )
}

function ItemActions({
  row,
  onOpenInbox,
  onOpenSession,
  onAskBerga,
}: Pick<Common, 'onOpenSession' | 'onAskBerga'> & { row: TowerRow; onOpenInbox: () => void }) {
  const needsYou = row.live === 'attention' && row.inbox
  const parent = row.parentSessionId

  return (
    <div className="flex flex-wrap gap-2">
      {needsYou && (
        <Button size="sm" onClick={onOpenInbox}>
          {t('Answer in Inbox')}
        </Button>
      )}
      <Button
        size="sm"
        variant={needsYou ? 'secondary' : 'primary'}
        onClick={() => onOpenSession(row.sessionId)}
      >
        {t('Open work session')}
      </Button>
      {parent && (
        <Button size="sm" variant="secondary" onClick={() => onOpenSession(parent)}>
          {t('Open origin conversation')}
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={onAskBerga}>
        <MessageSquare aria-hidden className="size-3.5" />
        {t('Ask BERGA')}
      </Button>
    </div>
  )
}

const originLabel = (row: TowerRow) => (row.source === 'bot' ? t('Bot conversation') : t('Task'))

function ItemFacts({ row, executor }: { row: TowerRow; executor?: string }) {
  const computer = [row.runtime, row.provider].filter(Boolean).join(' · ')

  return (
    <section aria-labelledby="berga-detail-facts">
      <h3 id="berga-detail-facts" className="text-[13px] font-semibold text-primary">
        {t('Details')}
      </h3>
      <dl className="mt-1">
        <Fact term={t('Status')}>{statusLabel(row.live)}</Fact>
        {executor && <Fact term={t('Executor')}>{executor}</Fact>}
        <Fact term={t('Origin')}>{originLabel(row)}</Fact>
        {computer && <Fact term={t('Computer')}>{computer}</Fact>}
        {row.model && <Fact term={t('Model')}>{row.model}</Fact>}
        {row.reportDelivery && <Fact term={t('Report')}>{deliveryLabel(row.reportDelivery)}</Fact>}
        {row.updatedAt && <Fact term={t('Updated')}>{shortTime(row.updatedAt)}</Fact>}
        {!row.owned && <Fact term={t('Access')}>{t('Shared with you')}</Fact>}
      </dl>
    </section>
  )
}

export function ItemDetail({
  row,
  onOpenInbox,
  ...common
}: Common & { row: TowerRow; onOpenInbox: () => void }) {
  const executor = row.botName ?? (row.botId ? common.botName(row.botId) : undefined)

  return (
    <article aria-labelledby="berga-detail-title" className="flex flex-col gap-4">
      <Header status={row.live} label={statusLabel(row.live)} onClose={common.onClose} />
      <div>
        <h2 id="berga-detail-title" className="text-[17px] font-semibold leading-snug text-primary">
          {row.title || t('Untitled')}
        </h2>
        <p className="mt-1 text-[12.5px] text-secondary">
          {[executor, originLabel(row)].filter(Boolean).join(' · ')}
        </p>
      </div>
      {row.summary && <ReportCard row={row} />}
      <ItemActions
        row={row}
        onOpenInbox={onOpenInbox}
        onOpenSession={common.onOpenSession}
        onAskBerga={common.onAskBerga}
      />
      <ItemFacts row={row} executor={executor} />
    </article>
  )
}

export function RequestDetail({
  request,
  teamId,
  refresh,
  ...common
}: Common & { request: BergaRequest; teamId: string; refresh: () => Promise<unknown> }) {
  const [confirm, setConfirm] = useState(false)
  const stop = useMutation(
    {
      mutationFn: () => stopRequest(teamId, request.id),
      onSuccess: () => {
        toast.success(t('Stop requested'))

        return refresh()
      },
    },
    queryClient,
  )
  const { done, total } = stepProgress(request)

  return (
    <article aria-labelledby="berga-detail-title" className="flex flex-col gap-4">
      <Header
        status={request.status}
        label={anyStatusLabel(request.status)}
        onClose={common.onClose}
      />
      <div>
        <h2 id="berga-detail-title" className="text-[17px] font-semibold leading-snug text-primary">
          {request.title || t('Untitled')}
        </h2>
        <p className="mt-1 text-[12.5px] text-secondary">
          {[
            t('Request'),
            t('{done} of {total} steps', { done, total }),
            shortTime(request.createdAt),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {request.originSessionId && (
          <Button size="sm" onClick={() => common.onOpenSession(request.originSessionId)}>
            {t('Open origin conversation')}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={common.onAskBerga}>
          <MessageSquare aria-hidden className="size-3.5" />
          {t('Ask BERGA')}
        </Button>
        {request.canStop && (
          <Button
            size="sm"
            variant="secondary"
            disabled={stop.isPending}
            onClick={() => setConfirm(true)}
          >
            {t('Stop request')}
          </Button>
        )}
      </div>
      <section aria-labelledby="berga-detail-steps">
        <h3 id="berga-detail-steps" className="text-[13px] font-semibold text-primary">
          {t('Steps')}
        </h3>
        <ol className="mt-2 flex flex-col gap-2">
          {request.steps.map((step, index) => {
            const { sessionId } = step

            return (
              <li key={`${String(index)}-${step.sessionId ?? step.title}`} className="flex gap-2">
                <StatusIcon status={step.status} className="mt-0.5" labelled />
                <div className="min-w-0 flex-1 text-[12.5px]">
                  <p className="font-medium text-primary">{step.title || t('Untitled')}</p>
                  <p className="text-secondary">
                    {[common.botName(step.botId), anyStatusLabel(step.status)]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {step.routingReason && (
                    <p className="mt-0.5 text-secondary">{step.routingReason}</p>
                  )}
                  {step.summary && (
                    <p className="mt-1 whitespace-pre-wrap break-words text-primary">
                      {step.summary}
                    </p>
                  )}
                  {stepReason(step) && <p className="mt-0.5 text-secondary">{stepReason(step)}</p>}
                </div>
                {sessionId && (
                  <Button size="xs" variant="ghost" onClick={() => common.onOpenSession(sessionId)}>
                    {t('Open')}
                  </Button>
                )}
              </li>
            )
          })}
        </ol>
      </section>
      <AppAlertDialog
        open={confirm}
        destructive
        title={t('Stop this request?')}
        description={t(
          'No new step starts, and the running ones are asked to stop. What already happened stays as it is.',
        )}
        confirmLabel={t('Stop request')}
        onConfirm={async () => {
          try {
            await stop.mutateAsync()
          } catch (error) {
            toast.apiError(t('Could not stop the request'), error)
          }
        }}
        onClose={() => setConfirm(false)}
      />
    </article>
  )
}
