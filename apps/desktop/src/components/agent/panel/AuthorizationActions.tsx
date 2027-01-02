// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { useContext, useEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { comboText } from '../../../lib/platform'
import { ApprovalCard } from '../../../mexerica/approvals/ApprovalCard'
import { approvalAction } from '../../../mexerica/chat/approval-copy'
import { externalMcpCopy } from '../../../mexerica/mcp-external-copy'
import { ToolRiskNotice } from '../../../mexerica/outside-signals/ToolRiskNotice'
import { NativeApprovalDetails } from '../../channels/NativeApprovalDetails'
import { ApprovalReplyStatus } from '../../channels/ApprovalReplyStatus'

import { Button } from '../../ui/button'

import { DistributionDraft } from './DistributionDraft'
import { distributionDraft } from './distribution-requests'
import { CardConversationContext } from './connectCardContext'
import { asksHere, AuthorizationActionContext } from './parts'
import { useDecisionKeys } from './useDecisionKeys'

import type { useToolApproval } from '../../channels/useToolApproval'
import type { NativeCuaApprovalSummary } from '../../../api/agent-chat-types'
import type { AutomationOffer } from '../../../mexerica/trigger-editor/automationAction'
import type { ToolRisk } from '../../../mexerica/outside-signals/tool-risk'
import type { Payment } from '../../../mexerica/payment-card/payment-field'
import type { ReactNode } from 'react'

export function AuthorizationApprovalActions({
  toolCallId,
  approvalId,
  reason,
  nativeApprovalId,
  explainId,
  action: label,
  risk,
  automation,
  payment,
  sent,
  known = true,
  onAskAgain,
  details,
  reply,
  children,
}: {
  toolCallId: string
  approvalId?: string
  reason?: string
  nativeApprovalId?: string
  /** The approval to ask about in plain words, where the server offers it (MEP-1830). */
  explainId?: string
  /** What the call does, as its line shows it: the card names it (MEP-983). */
  action?: string
  risk?: ToolRisk
  automation?: AutomationOffer
  payment?: Payment
  /** What the service receives for it. */
  sent?: unknown
  /** False when nothing on the card says what would be done: it then offers no Approve. */
  known?: boolean
  onAskAgain?: () => void
  /** The rest of what the tool receives, folded. */
  details?: () => ReactNode
  reply?: ReturnType<typeof useToolApproval>
  /** Exactly what would run, always in sight, also where nobody can answer it. */
  children?: ReactNode
}) {
  const ctx = useContext(AuthorizationActionContext)
  const botName = useContext(CardConversationContext)?.name
  const cardRef = useRef<HTMLDivElement | null>(null)
  // Read-only sessions never expose approve/deny. Otherwise only the latest
  // unresolved authorization shows buttons; a superseded earlier block only says
  // what it asked (the newer attempt's card owns the prompt).
  const live = asksHere(ctx, toolCallId, approvalId)
  const loadSummary = ctx?.loadNativeCuaSummary
  const explain = ctx?.explain
  const [read, setRead] = useState<{ id: string; summary?: NativeCuaApprovalSummary }>()
  const summary = read?.id === nativeApprovalId ? read?.summary : undefined
  const [editing, setEditing] = useState<string>()
  const input = sent as { command?: unknown; title?: unknown } | null
  const line = input?.command ?? input?.title ?? label
  const draft =
    known &&
    !payment &&
    !nativeApprovalId &&
    toolCallId.startsWith('nuphos-') &&
    (approvalId === toolCallId || approvalId === 'openab:' + toolCallId)
      ? distributionDraft(line)
      : null
  const isEditing = Boolean(draft && editing === toolCallId)
  const ready = known && !isEditing && (!nativeApprovalId || Boolean(summary))

  useEffect(() => {
    if (!live || !nativeApprovalId || !loadSummary) return
    let current = true
    const update = (summary?: NativeCuaApprovalSummary) => {
      if (current) setRead({ id: nativeApprovalId, summary })
    }

    void loadSummary(nativeApprovalId).then(update, () => update())

    return () => {
      current = false
    }
  }, [live, loadSummary, nativeApprovalId])

  const decide = (decision: 'once' | 'deny') =>
    reply
      ? void reply.decide(decision === 'once' ? 'allow' : 'reject')
      : ctx?.decide(toolCallId, decision)
  const ownButtonsOnly = ctx?.ownButtonsOnly
  const act = useDecisionKeys(
    cardRef,
    live && !isEditing && !ownButtonsOnly && !reply?.sending && !reply?.result?.ok,
    (key) => {
      if (key.kind === 'option' || (key.kind === 'approve' && !ready)) return false
      decide(key.kind === 'approve' ? 'once' : 'deny')

      return true
    },
  )
  const press = (decision: 'once' | 'deny') =>
    ownButtonsOnly ? decide(decision) : act(() => decide(decision))

  if (!live) return <>{children}</>

  return (
    <ApprovalCard
      ref={cardRef}
      className="mt-2"
      name={botName}
      action={approvalAction(label, Infinity)}
      payment={payment}
      sent={sent}
      // Mexerica: asked because the Bot read plugin data in this turn (MEP-593).
      reason={
        reason === 'after_external_read'
          ? externalMcpCopy()[2]
          : reason === 'after_plugin_read'
            ? t(
                'Authorization required — this request came after the Bot read conversations of a project. Check it before allowing.',
              )
            : reason && t('Authorization required — {reason}', { reason })
      }
      known={known}
      details={details}
      explain={explain && explainId ? { id: explainId, ask: () => explain(explainId) } : undefined}
      automation={automation && ctx?.teamId ? { teamId: ctx.teamId, offer: automation } : undefined}
      status={reply ? <ApprovalReplyStatus {...reply} /> : ctx?.problem}
      disabled={reply?.sending}
      answered={reply?.result?.ok}
      incomplete={!ready}
      hints={
        ownButtonsOnly
          ? undefined
          : {
              allow: t('Approve once ({shortcut})', { shortcut: comboText('mod+enter') }),
              deny: t('Deny ({shortcut})', { shortcut: comboText('mod+backspace') }),
            }
      }
      onAllow={() => press('once')}
      onDeny={() => press('deny')}
      onAskAgain={onAskAgain}
    >
      {children}
      {draft &&
        !reply?.sending &&
        !reply?.result?.ok &&
        (isEditing ? (
          <DistributionDraft key={toolCallId} draft={draft} cancel={() => setEditing(undefined)} />
        ) : (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setEditing(toolCallId)}
          >
            {t('Edit')}
          </Button>
        ))}
      <ToolRiskNotice risk={risk} />
      {nativeApprovalId && (
        <NativeApprovalDetails
          summary={summary}
          loading={Boolean(loadSummary && read?.id !== nativeApprovalId)}
        />
      )}
    </ApprovalCard>
  )
}
