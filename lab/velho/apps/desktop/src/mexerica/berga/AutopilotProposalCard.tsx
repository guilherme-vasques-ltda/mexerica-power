// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation } from '@tanstack/react-query'
import clsx from 'clsx'
import { Send } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { sendErrorNotice } from './autopilot-notices'
import { BergaError, dismissAutopilotProposal, sendAutopilotReply } from './client'
import { AUTOPILOT_MAX_REPLY_CHARS } from './contract'
import { autopilotReasonLabel, autopilotVerdictLabel } from './autopilot-labels'
import { shortTime } from './labels'
import { bergaKeys } from './queries'

import type { AutopilotProposal } from './contract'

type CardProps = {
  proposal: AutopilotProposal
  teamId: string
  userId: string
  assistedEnabled: boolean
  onStatus: (message: string) => void
  onOpenSession: (sessionId: string) => void
}

const isValidReply = (value: string) =>
  value.length > 0 && value.length <= AUTOPILOT_MAX_REPLY_CHARS

function showNotice(kind: 'info' | 'success' | 'error', text: string) {
  if (kind === 'error') toast.error(text)
  else if (kind === 'success') toast.success(text)
  else toast.info(text)
}

function ReplyBox({
  suggestedReply,
  assistedEnabled,
  busy,
  reply,
  onChange,
}: {
  suggestedReply: string
  assistedEnabled: boolean
  busy: boolean
  reply: string
  onChange: (value: string) => void
}) {
  return (
    <div className="space-y-1.5 rounded-lg bg-surface-sunken p-2 text-primary [overflow-wrap:anywhere]">
      <p className="text-xs text-secondary">{t('Suggested reply')}</p>
      {assistedEnabled ? (
        <>
          <textarea
            dir="auto"
            rows={2}
            maxLength={AUTOPILOT_MAX_REPLY_CHARS}
            aria-label={t('Reply to send')}
            disabled={busy}
            value={reply}
            onChange={(event) => onChange(event.target.value)}
            className="w-full resize-y rounded border border-line-control/70 bg-surface-raised px-2 py-1.5 text-[12.5px] text-primary focus:border-action-primary focus:outline-none disabled:opacity-60"
          />
          <p className="text-[11px] text-tertiary">
            {t('Nothing is sent until you click Send reply.')}
          </p>
        </>
      ) : (
        <>
          <p dir="auto" className="select-text whitespace-pre-wrap">
            {suggestedReply}
          </p>
          <p className="text-[11px] text-tertiary">
            {t('Diagnostic only — open the task to reply.')}
          </p>
        </>
      )}
    </div>
  )
}

export function AutopilotProposalCard({
  proposal,
  teamId,
  userId,
  assistedEnabled,
  onStatus,
  onOpenSession,
}: CardProps) {
  const verdict = autopilotVerdictLabel(proposal.verdict)
  const title = proposal.taskTitle || t('Untitled')
  const [reply, setReply] = useState(proposal.suggestedReply ?? '')
  const trimmedReply = reply.trim()
  const hasSuggestion = proposal.verdict === 'nudge' && Boolean(proposal.suggestedReply)
  const showSend = assistedEnabled && hasSuggestion
  const canSend = showSend && isValidReply(trimmedReply)

  const dismiss = useMutation(
    {
      mutationFn: () => dismissAutopilotProposal(teamId, proposal.id),
      networkMode: 'always',
      onError: (error) => {
        if (error instanceof BergaError && error.status === 409)
          toast.info(t('This proposal is already closed.'))
        else toast.error(t('Could not dismiss this proposal.'))
      },
      onSettled: async () => {
        await queryClient.invalidateQueries({ queryKey: bergaKeys.autopilot(teamId, userId) })
      },
    },
    queryClient,
  )

  const send = useMutation(
    {
      mutationFn: () => sendAutopilotReply(teamId, proposal.id, { reply: trimmedReply, locale }),
      networkMode: 'always',
      onSuccess: () => {
        const message = t('Reply sent to {title}', { title })

        onStatus(message)
        toast.success(message, undefined, {
          action: { label: t('Open task'), onClick: () => onOpenSession(proposal.sessionId) },
        })
      },
      onError: (error) => {
        const notice = sendErrorNotice(error)

        onStatus(notice.text)
        showNotice(notice.kind, notice.text)
      },
      onSettled: async () => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: bergaKeys.autopilot(teamId, userId) }),
          queryClient.invalidateQueries({ queryKey: bergaKeys.autopilotAudit(teamId, userId) }),
          queryClient.invalidateQueries({ queryKey: bergaKeys.tower(teamId, userId) }),
        ])
      },
    },
    queryClient,
  )

  const busy = dismiss.isPending || send.isPending

  return (
    <li className="space-y-2 rounded-lg border border-line-control/70 bg-surface-raised p-3 text-[12.5px]">
      <div className="flex items-center justify-between gap-2 text-xs text-secondary">
        <span className="flex items-center gap-1.5 font-medium">
          <span
            aria-hidden
            className={clsx(
              'inline-block size-1.5 shrink-0 rounded-full',
              proposal.verdict === 'nudge' ? 'bg-action-primary' : 'bg-status-warning',
            )}
          />
          {verdict}
        </span>
        {proposal.analyzedAt && (
          <span className="shrink-0 tabular-nums text-tertiary">
            {shortTime(proposal.analyzedAt)}
          </span>
        )}
      </div>
      <div className="[overflow-wrap:anywhere]">
        <p className="font-semibold text-primary">{title}</p>
        <p className="mt-0.5 text-xs text-tertiary">{autopilotReasonLabel(proposal.reasonCode)}</p>
        <p className="mt-1 leading-snug text-secondary">{proposal.summary}</p>
      </div>
      {hasSuggestion && proposal.suggestedReply && (
        <ReplyBox
          suggestedReply={proposal.suggestedReply}
          assistedEnabled={assistedEnabled}
          busy={busy}
          reply={reply}
          onChange={setReply}
        />
      )}
      <div className="flex flex-wrap gap-1.5">
        {showSend && (
          <Button
            size="xs"
            aria-label={t('Send reply to {title}', { title })}
            disabled={busy || !canSend}
            onClick={() => send.mutate()}
          >
            <Send aria-hidden className="size-3" />
            {send.isPending ? t('Sending…') : t('Send reply')}
          </Button>
        )}
        <Button
          size="xs"
          variant={showSend ? 'secondary' : 'primary'}
          aria-label={t('Open task: {title}', { title })}
          disabled={busy}
          onClick={() => onOpenSession(proposal.sessionId)}
        >
          {t('Open task')}
        </Button>
        <Button
          size="xs"
          variant="secondary"
          aria-label={t('Dismiss proposal: {title}', { title })}
          disabled={busy}
          onClick={() => dismiss.mutate()}
        >
          {t('Dismiss')}
        </Button>
      </div>
    </li>
  )
}
