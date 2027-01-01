// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { api } from '../../api'
import { ApprovalReplyStatus } from '../../components/channels/ApprovalReplyStatus'
import { NativeApprovalDetails } from '../../components/channels/NativeApprovalDetails'
import { useRecordedApprovalDetails } from '../../components/channels/useRecordedApprovalDetails'
import { useToolApproval } from '../../components/channels/useToolApproval'
import { ToolApprovalDetails } from '../../components/channels/ToolApprovalDetails'
import { locale, t } from '../../i18n'
import { ApprovalCard } from '../../mexerica/approvals/ApprovalCard'
import { ExpiredApprovals } from '../../mexerica/approvals/ExpiredApprovals'
import { approvalMarks } from '../../mexerica/outside-signals/approval-marks'
import { saysWhatItAsks, whatItAsks } from '../../mexerica/approvals/what-it-asks'
import { useApprovalScroll } from '../../mexerica/inbox-approval/useApprovalScroll'
import { ToolRiskNotice } from '../../mexerica/outside-signals/ToolRiskNotice'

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
    payment: request.payment,
  }
  const details = useRecordedApprovalDetails(
    teamId,
    conversation.sessionId,
    request.approvalNeedsDetails ? waitId : undefined,
  )
  const call = details.data?.call
  const asks = whatItAsks(call ?? asked)
  const risk = call ? approvalMarks(call).risk : request.risk
  const {
    viewport,
    article,
    details: detailsRef,
    pageScroll,
    detailsHeight,
  } = useApprovalScroll(!request.approvalTimedOut)
  const detailsScroll = detailsHeight !== undefined
  const scrollFocus =
    'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-line-focus'

  return (
    <div
      ref={viewport}
      tabIndex={pageScroll ? 0 : undefined}
      role={pageScroll ? 'region' : undefined}
      aria-label={pageScroll ? t('Details') : undefined}
      data-approval-scroll={pageScroll ? '' : undefined}
      className={`flex min-h-0 flex-1 flex-col overflow-y-auto ${scrollFocus}`}
    >
      <article
        ref={article}
        data-tool-approval={request.toolCallId}
        data-inbox-card={request.id}
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[790px] shrink-0 flex-col px-4 pb-10 pt-5 @lg:px-7 @lg:pt-9 outline-none"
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
              face={false}
            />
          </div>
        ) : (
          <ApprovalCard
            className="mt-3"
            agentId={null}
            name={source.title || undefined}
            action={asks.action}
            payment={asks.payment}
            sent={asks.sent}
            known={saysWhatItAsks(asks)}
            partial={asks.cut}
            incomplete={request.approvalNeedsDetails && (!call || typeof call.input === 'string')}
            explain={
              request.approvalExplainable && waitId
                ? {
                    id: waitId,
                    ask: () =>
                      api.agentExplainToolApproval(conversation.sessionId, waitId, teamId, locale),
                  }
                : undefined
            }
            beforeDetails={
              <div data-approval-details="" className="flex flex-col gap-2 empty:hidden">
                <ToolRiskNotice risk={risk} />
                <ToolApprovalDetails
                  input={asks.details}
                  command={asks.command}
                  changes={asks.changes}
                />
                {details.data?.summary && <NativeApprovalDetails summary={details.data.summary} />}
                {request.approvalNeedsDetails && !details.data && !reply.result?.ok && (
                  <NativeApprovalDetails
                    loading={!details.isError}
                    onRetry={details.isError ? () => void details.refetch() : undefined}
                  />
                )}
              </div>
            }
            wrapDetails={(content) => (
              <div
                ref={detailsRef}
                tabIndex={detailsScroll ? 0 : undefined}
                role={detailsScroll ? 'region' : undefined}
                aria-label={detailsScroll ? t('Details') : undefined}
                data-approval-details=""
                data-approval-scroll={detailsScroll ? '' : undefined}
                style={{ maxHeight: detailsHeight }}
                className={detailsScroll ? `leading-5 overflow-y-auto ${scrollFocus}` : 'leading-5'}
              >
                <div className="flow-root">{content}</div>
              </div>
            )}
            status={<ApprovalReplyStatus {...reply} />}
            disabled={reply.sending}
            answered={reply.result?.ok}
            onAllow={() => void reply.decide('allow')}
            onDeny={() => void reply.decide('reject')}
            onAskAgain={request.approvalAskAgain ? () => void reply.decide('again') : undefined}
          >
            <ToolApprovalDetails description={asks.said} />
          </ApprovalCard>
        )}
      </article>
    </div>
  )
}
