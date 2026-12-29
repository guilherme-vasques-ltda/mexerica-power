import { X } from 'lucide-react'

import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { CodeSection } from '../../components/agent/panel/CommandTerminalView'
import { useToolApproval } from '../../components/channels/useToolApproval'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { FileChanges } from './FileChanges'
import { saysWhatItAsks, whatItAsks } from './what-it-asks'

import type { AskedRequest } from './what-it-asks'

export type ExpiredApproval = AskedRequest & {
  waitId: string
  toolCallId: string
  /** When it was asked, epoch milliseconds. */
  at: number
  /** The server can have the Bot ask again; an older one only takes a refusal. */
  askAgain?: boolean
}

/**
 * Approvals nobody answered in time: they are over, so they never look like waiting. One line and
 * its own two buttons for each; neither button allows anything.
 */
export function ExpiredApprovals({
  approvals,
  sessionId,
  teamId,
  botName,
  named = true,
}: {
  approvals: readonly ExpiredApproval[]
  sessionId: string
  teamId: string
  botName?: string
  /** False under a step that already says what it does. */
  named?: boolean
}) {
  if (approvals.length === 0) return null

  return (
    <section
      data-expired-approvals=""
      className="rounded-xl border border-line-control bg-surface-raised px-3 py-2.5"
    >
      <h3 className="text-[12.5px] font-medium text-secondary">
        {approvals.length === 1
          ? t('1 request expired. Nothing was done.')
          : t('{count} requests expired. Nothing was done.', { count: approvals.length })}
      </h3>
      <ul className="flex flex-col divide-y divide-line-control/60">
        {approvals.map((approval) => (
          <ExpiredRow key={approval.waitId} {...{ approval, sessionId, teamId, botName, named }} />
        ))}
      </ul>
    </section>
  )
}

function ExpiredRow({
  approval,
  sessionId,
  teamId,
  botName,
  named,
}: {
  approval: ExpiredApproval
  sessionId: string
  teamId: string
  botName?: string
  named: boolean
}) {
  const reply = useToolApproval(sessionId, approval.toolCallId, teamId, approval.waitId)
  const asks = whatItAsks(approval)
  const known = saysWhatItAsks({ ...asks, cut: undefined })
  const failed = reply.failed || reply.result?.delivery === 'failed'
  const when = relativeTimeFromNow(new Date(approval.at).toISOString())

  if (reply.result?.ok && !reply.result.late) return null

  return (
    <li data-expired-approval={approval.waitId} className="flex flex-col gap-1.5 py-2 last:pb-0">
      {named && (
        <p className="break-words text-[13px] text-main">
          {known ? asks.action : t('There is no way to tell what this request was.')}
        </p>
      )}
      {named && asks.said && (
        <p className="break-words text-[12.5px] text-secondary">{asks.said}</p>
      )}
      <p className="text-[12px] text-tertiary">{[botName, when].filter(Boolean).join(' · ')}</p>
      {named && (asks.command ?? asks.changes ?? asks.details) !== undefined && (
        <details className="text-[12px] text-secondary">
          <summary className="w-fit cursor-pointer">{t('View details')}</summary>
          <div className="mt-1.5">
            {asks.command !== undefined && (
              <CodeSection label={t('Command|noun')} value={asks.command} />
            )}
            {asks.changes && <FileChanges changes={asks.changes} />}
            {asks.details !== undefined && <CodeSection label={t('Input')} value={asks.details} />}
          </div>
        </details>
      )}
      {reply.result?.ok ? (
        <p role="status" className="text-[12px] text-secondary">
          {failed ? t('Could not send your answer') : t('The Bot was told to ask you again.')}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {approval.askAgain ? (
            <Button
              size="sm"
              type="button"
              variant="secondary"
              disabled={reply.sending}
              onClick={() => void reply.decide('again')}
            >
              {t('Ask again')}
            </Button>
          ) : (
            <span className="text-[12px] text-secondary">
              {t('If you still want it, ask the Bot in the chat.')}
            </span>
          )}
          <Button
            size="sm"
            type="button"
            variant="ghost"
            disabled={reply.sending}
            onClick={() => void reply.decide(approval.askAgain ? 'dismiss' : 'reject')}
          >
            <X aria-hidden className="size-3.5" />
            {t('Dismiss')}
          </Button>
          {failed && (
            <span role="alert" className="text-[12px] text-status-danger">
              {t('Could not send your answer')}
            </span>
          )}
        </div>
      )}
    </li>
  )
}
