import { ChevronDown, Citrus, ExternalLink } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { confirmationStatusLabel } from '../projects-area/workflows/labels'
import { openWorkflowsPage } from '../projects-area/workflows/navigation'

import { needsAttention, useCollapsed } from './useCollapsed'

import type { FollowedConfirmation } from '../projects-area/workflows/model'

const statusLabel = (status: FollowedConfirmation['status']) =>
  status === 'used' ? t('Confirmation advanced the workflow') : confirmationStatusLabel(status)

function Deadline({ at }: { at: string }) {
  const formatted = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(at))

  return (
    <p>
      {t('Deadline')}{' '}
      <time dateTime={at} className="tabular-nums text-main">
        {formatted}
      </time>
    </p>
  )
}

function ActionLink({ href }: { href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="inline-flex min-w-0 items-center gap-1.5 rounded font-medium text-link outline-none hover:underline focus-visible:ring-1 focus-visible:ring-line-focus"
    >
      <ExternalLink aria-hidden className="size-3.5 shrink-0" />
      {t('Open link')}
      <bdi dir="ltr" className="break-all">
        {new URL(href).host}
      </bdi>
    </a>
  )
}

/** One wait. It has no way to confirm: only the signed notice of the service does that. */
export function FollowConfirmationCard({
  teamId,
  wait,
}: {
  teamId: string
  wait: FollowedConfirmation
}) {
  const titleId = useId()
  const bodyId = useId()
  const { collapsed, toggle } = useCollapsed(wait.runId, wait.status)
  const used = wait.status === 'used'
  const link = wait.status === 'waiting' ? wait.link : null
  const deadline = used ? null : wait.deadline

  return (
    <article
      aria-labelledby={titleId}
      className="rounded-lg border border-line-control bg-surface-raised px-3 py-2 text-[12px] text-secondary"
    >
      <div className="flex items-start gap-x-2">
        <div className="flex min-w-0 grow flex-wrap items-center gap-x-2 gap-y-1">
          <Citrus aria-hidden className="size-3.5 shrink-0 text-action-primary" />
          <h3
            id={titleId}
            title={wait.stageTitle}
            className={`min-w-0 grow basis-32 text-[13px] leading-6 font-semibold text-main ${collapsed ? 'truncate' : 'break-words'}`}
          >
            {wait.stageTitle}
          </h3>
          <p
            role="status"
            className={
              needsAttention.has(wait.status)
                ? 'font-medium text-status-attention'
                : 'font-medium text-main'
            }
          >
            {statusLabel(wait.status)}
          </p>
          {collapsed && deadline && <Deadline at={deadline} />}
          {collapsed && link && <ActionLink href={link} />}
        </div>
        <Button
          type="button"
          size="icon-sm"
          className="shrink-0"
          variant="ghost"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          aria-label={t('Details of {name}', { name: wait.stageTitle })}
          onClick={toggle}
        >
          <ChevronDown
            aria-hidden
            className={`size-3.5 transition-transform motion-reduce:transition-none ${collapsed ? '' : 'rotate-180'}`}
          />
        </Button>
      </div>
      <div id={bodyId} hidden={collapsed}>
        {!collapsed && (
          <div className="space-y-1.5 pt-1.5">
            <p className="break-words">
              <bdi>{wait.workflowName}</bdi>
              {wait.source && (
                <>
                  {' · '}
                  {t('Source')}: <bdi>{wait.source}</bdi>
                </>
              )}
              {' · '}
              {t('Request reference')} <bdi className="break-all">{wait.reference}</bdi>
            </p>
            {!used && wait.instruction && (
              <p className="break-words text-[13px] text-main" dir="auto">
                {wait.instruction}
              </p>
            )}
            {wait.nextStage && (
              <p className="text-main">
                {t('Next step started: {step}', { step: wait.nextStage })}
              </p>
            )}
            {deadline && <Deadline at={deadline} />}
            {link && (
              <p>{t('Opening the link does not confirm. The service sends the confirmation.')}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {link && <ActionLink href={link} />}
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="ms-auto"
                onClick={() => openWorkflowsPage(teamId, wait.projectId)}
              >
                {t('Open workflows')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </article>
  )
}
