// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ShieldCheck } from 'lucide-react'
import { api } from '../../api'
import { ApprovalReplyStatus } from '../../components/channels/ApprovalReplyStatus'
import { useToolApproval } from '../../components/channels/useToolApproval'
import { ToolApprovalDetails } from '../../components/channels/ToolApprovalDetails'
import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'
import { ApprovalExplain } from '../../mexerica/approval-explain/ApprovalExplain'
import { ExpiredApprovals } from '../../mexerica/approvals/ExpiredApprovals'
import { UnknownApproval } from '../../mexerica/approvals/UnknownApproval'
import { saysWhatItAsks, whatItAsks } from '../../mexerica/approvals/what-it-asks'

import { InboxAuthor } from './InboxAuthor'

import type { InboxQuestion } from './inboxItems'
import type { AgentConversation } from '../../api/agent-types'

/**
 * A tool call a conversation's turn waits on, as a page of the Inbox: the call's
 * title, and Approve once or Deny, sent as the conversation's own approval card does.
 * It leaves the list once the runtime drops the request.
 */
export function ToolApprovalCard({
  teamId,
  row: { conversation, bot, request },
  onOpenSource,
}: {
  teamId: string
  row: InboxQuestion
  onOpenSource: (source: AgentConversation) => void
}) {
  const source = bot ?? conversation
  const reply = useToolApproval(
    conversation.sessionId,
    request.toolCallId ?? '',
    teamId,
    request.approvalWaitId,
  )
  const waitId = request.approvalWaitId
  const asked = {
    title: request.approvalTitle,
    description: request.body,
    input: request.input,
  }
  const asks = whatItAsks(asked)
  const known = saysWhatItAsks(asks)
  const sent = reply.sending || reply.result?.ok

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <article
        data-tool-approval={request.toolCallId}
        data-inbox-card={request.id}
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[790px] flex-col px-4 pb-10 pt-5 @lg:px-7 @lg:pt-9 outline-none"
      >
        <InboxAuthor
          conversation={source}
          askedAt={request.askedAt}
          onOpen={() => onOpenSource(source)}
        />
        {request.approvalTimedOut ? (
          <div className="mt-3">
            <ExpiredApprovals
              approvals={[
                {
                  ...asked,
                  waitId: waitId ?? '',
                  toolCallId: request.toolCallId ?? '',
                  at: Date.parse(request.askedAt),
                  askAgain: request.approvalAskAgain,
                },
              ]}
              sessionId={conversation.sessionId}
              teamId={teamId}
              botName={source.title}
            />
          </div>
        ) : (
          <>
            <h1 className="mt-3 flex items-start gap-2 text-[18px] font-semibold leading-7 text-main">
              <ShieldCheck aria-hidden className="mt-1.5 size-5 shrink-0 text-warning" />
              <span className="min-w-0 break-words">{request.question}</span>
            </h1>
            <ToolApprovalDetails
              description={request.body}
              input={asks.changes ? undefined : request.input}
              changes={asks.changes}
              risk={request.risk}
            />
            {known && request.approvalExplainable && waitId && !reply.result?.ok && (
              <ApprovalExplain
                onAsk={() =>
                  api.agentExplainToolApproval(conversation.sessionId, waitId, teamId, locale)
                }
              />
            )}
            <ApprovalReplyStatus {...reply} />
            {!known && !reply.result?.ok && (
              <UnknownApproval
                partial={asks.cut}
                disabled={sent}
                onAskAgain={request.approvalAskAgain ? () => void reply.decide('again') : undefined}
                onDeny={() => void reply.decide('reject')}
              />
            )}
            {known && !reply.result?.ok && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  type="button"
                  disabled={sent}
                  onClick={() => void reply.decide('allow')}
                >
                  {t('Approve once')}
                </Button>
                <Button
                  size="sm"
                  type="button"
                  variant="secondary"
                  disabled={sent}
                  onClick={() => void reply.decide('reject')}
                >
                  {t('Deny')}
                </Button>
              </div>
            )}
          </>
        )}
      </article>
    </div>
  )
}
