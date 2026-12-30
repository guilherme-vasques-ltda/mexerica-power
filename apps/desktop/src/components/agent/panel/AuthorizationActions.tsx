// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { useContext, useEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { comboText } from '../../../lib/platform'
import { ApprovalSource } from '../../../mexerica/approval-source/ApprovalSource'
import { ApprovalCard } from '../../../mexerica/approvals/ApprovalCard'
import { approvalAction, computerActionText } from '../../../mexerica/chat/approval-copy'
import { externalMcpCopy } from '../../../mexerica/mcp-external-copy'
import { ToolRiskNotice } from '../../../mexerica/outside-signals/ToolRiskNotice'

import { CardConversationContext } from './connectCardContext'
import { asksHere, AuthorizationActionContext } from './parts'
import { useDecisionKeys } from './useDecisionKeys'

import type { ApprovalSourceRequest } from '../../../../shared/mexerica/approval-source'
import type { NativeCuaApprovalSummary } from '../../../api/agent-chat-types'
import type { AutomationOffer } from '../../../mexerica/trigger-editor/automationAction'
import type { ToolRisk } from '../../../mexerica/outside-signals/tool-risk'
import type { ReactNode } from 'react'

export function AuthorizationApprovalActions({
  toolCallId,
  reason,
  nativeApprovalId,
  explainId,
  source,
  action: label,
  risk,
  automation,
  known = true,
  onAskAgain,
  details,
  children,
}: {
  toolCallId: string
  reason?: string
  nativeApprovalId?: string
  /** The approval to ask about in plain words, where the server offers it (MEP-1830). */
  explainId?: string
  source?: ApprovalSourceRequest
  /** What the call does, as its line shows it: the card names it (MEP-983). */
  action?: string
  risk?: ToolRisk
  automation?: AutomationOffer
  /** False when nothing on the card says what would be done: it then offers no Approve. */
  known?: boolean
  onAskAgain?: () => void
  /** The rest of what the tool receives, folded. */
  details?: () => ReactNode
  /** Exactly what would run, always in sight, also where nobody can answer it. */
  children?: ReactNode
}) {
  const ctx = useContext(AuthorizationActionContext)
  const botName = useContext(CardConversationContext)?.name
  const cardRef = useRef<HTMLDivElement | null>(null)
  // Read-only sessions never expose approve/deny. Otherwise only the latest
  // unresolved authorization shows buttons; a superseded earlier block only says
  // what it asked (the newer attempt's card owns the prompt).
  const live = asksHere(ctx, toolCallId)
  const loadSummary = ctx?.loadNativeCuaSummary
  const explain = ctx?.explain
  const [read, setRead] = useState<{ id: string; summary?: NativeCuaApprovalSummary }>()
  const summary = read?.id === nativeApprovalId ? read?.summary : undefined
  const ready = known && (!nativeApprovalId || Boolean(summary))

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

  const decide = (decision: 'once' | 'deny') => ctx?.decide(toolCallId, decision)
  const ownButtonsOnly = ctx?.ownButtonsOnly
  const act = useDecisionKeys(cardRef, live && !ownButtonsOnly, (key) => {
    if (key.kind === 'option' || (key.kind === 'approve' && !ready)) return false
    decide(key.kind === 'approve' ? 'once' : 'deny')

    return true
  })
  const press = (decision: 'once' | 'deny') =>
    ownButtonsOnly ? decide(decision) : act(() => decide(decision))

  if (!live) return <>{children}</>

  return (
    <ApprovalCard
      ref={cardRef}
      className="mt-2"
      name={botName}
      action={approvalAction(label, Infinity)}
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
      status={ctx?.problem}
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
      <ToolRiskNotice risk={risk} />
      {source && <ApprovalSource request={source} />}
      {nativeApprovalId && (
        <div className="space-y-1 break-words text-[13px] text-main">
          {summary ? (
            <>
              <div>{computerActionText(summary.tool)}</div>
              {summary.pid && <div>{t('Target PID {pid}', { pid: summary.pid })}</div>}
              {summary.frontmost && <div>{t('Target is the foreground application')}</div>}
              {summary.origin && <div>{t('Origin {origin}', { origin: summary.origin })}</div>}
              {summary.characters !== undefined && (
                <div>{t('Text length {count} characters', { count: summary.characters })}</div>
              )}
              {summary.key && (
                <div>
                  {t('Keyboard shortcut {shortcut}', {
                    shortcut: [...(summary.modifiers ?? []), summary.key].join(' + '),
                  })}
                </div>
              )}
            </>
          ) : read?.id === nativeApprovalId || !loadSummary ? (
            t('Could not load approval details')
          ) : (
            t('Loading…')
          )}
        </div>
      )}
    </ApprovalCard>
  )
}
