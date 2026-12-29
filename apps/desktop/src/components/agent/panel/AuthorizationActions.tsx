// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { ShieldCheck } from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { comboText } from '../../../lib/platform'
import { ApprovalExplain } from '../../../mexerica/approval-explain/ApprovalExplain'
import { UnknownApproval } from '../../../mexerica/approvals/UnknownApproval'
import {
  approvalAction,
  approvalSentence,
  approveButtonText,
  computerActionText,
} from '../../../mexerica/chat/approval-copy'
import { externalMcpCopy } from '../../../mexerica/mcp-external-copy'
import { ToolRiskNotice } from '../../../mexerica/outside-signals/ToolRiskNotice'
import { AlwaysInAutomation } from '../../../mexerica/trigger-editor/AlwaysInAutomation'
import { Button } from '../../ui/button'

import { CardConversationContext } from './connectCardContext'
import { AuthorizationActionContext } from './parts'
import { useDecisionKeys } from './useDecisionKeys'

import type { NativeCuaApprovalSummary } from '../../../api/agent-chat-types'
import type { AutomationOffer } from '../../../mexerica/trigger-editor/automationAction'
import type { ToolRisk } from '../../../mexerica/outside-signals/tool-risk'

export function AuthorizationApprovalActions({
  toolCallId,
  reason,
  nativeApprovalId,
  explainId,
  action: label,
  risk,
  automation,
  known = true,
  onAskAgain,
}: {
  toolCallId: string
  reason?: string
  nativeApprovalId?: string
  /** The approval to ask about in plain words, where the server offers it (MEP-1830). */
  explainId?: string
  /** What the call does, as its line shows it: the card and its button name it (MEP-983). */
  action?: string
  risk?: ToolRisk
  automation?: AutomationOffer
  /** False when nothing on the card says what would be done: it then offers no Approve. */
  known?: boolean
  onAskAgain?: () => void
}) {
  const action = approvalAction(label)
  const ctx = useContext(AuthorizationActionContext)
  const botName = useContext(CardConversationContext)?.name
  const cardRef = useRef<HTMLDivElement | null>(null)
  // Read-only sessions never expose approve/deny. Otherwise only the latest
  // unresolved authorization shows buttons; a superseded earlier block renders
  // nothing (the newer attempt's card owns the prompt).
  const live = Boolean(ctx && !ctx.readOnly && ctx.activeToolCallId === toolCallId)
  const loadSummary = ctx?.loadNativeCuaSummary
  const explain = ctx?.explain
  const [details, setDetails] = useState<{ id: string; summary?: NativeCuaApprovalSummary }>()
  const summary = details?.id === nativeApprovalId ? details?.summary : undefined
  const ready = known && (!nativeApprovalId || Boolean(summary))

  useEffect(() => {
    if (!live || !nativeApprovalId || !loadSummary) return
    let current = true
    const update = (summary?: NativeCuaApprovalSummary) => {
      if (current) setDetails({ id: nativeApprovalId, summary })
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

  if (!live) return null

  return (
    <div
      ref={cardRef}
      data-decision-card=""
      className="mt-2 rounded-lg border border-warning/40 bg-warning/5 px-3 py-2.5"
    >
      <div className="flex items-start gap-1.5 text-[12px] text-main">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-warning" strokeWidth={2} />
        <span>
          {/* Mexerica: asked because the Bot read plugin data in this turn (MEP-593). */}
          {reason === 'after_external_read'
            ? externalMcpCopy()[2]
            : reason === 'after_plugin_read'
              ? t(
                  'Authorization required — this request came after the Bot read conversations of a project. Check it before allowing.',
                )
              : reason
                ? t('Authorization required — {reason}', { reason })
                : approvalSentence(action, botName)}
        </span>
      </div>
      <ToolRiskNotice risk={risk} />
      {nativeApprovalId && (
        <div className="mt-2 space-y-1 break-words text-[12px] text-main">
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
          ) : details?.id === nativeApprovalId || !loadSummary ? (
            t('Could not load approval details')
          ) : (
            t('Loading…')
          )}
        </div>
      )}
      {explain && explainId && <ApprovalExplain key={explainId} onAsk={() => explain(explainId)} />}
      {!known ? (
        <UnknownApproval onAskAgain={onAskAgain} onDeny={() => press('deny')} />
      ) : (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={!ready}
            type="button"
            title={
              ownButtonsOnly
                ? undefined
                : t('Approve once ({shortcut})', { shortcut: comboText('mod+enter') })
            }
            onClick={() => press('once')}
          >
            <span className="max-w-[36ch] truncate">{approveButtonText(action)}</span>
          </Button>
          {automation && ctx?.teamId && (
            <AlwaysInAutomation
              teamId={ctx.teamId}
              offer={automation}
              onAllowed={() => press('once')}
            />
          )}
          <button
            type="button"
            title={
              ownButtonsOnly
                ? undefined
                : t('Deny ({shortcut})', { shortcut: comboText('mod+backspace') })
            }
            onClick={() => press('deny')}
            className="inline-flex h-8 items-center rounded-md px-3 text-[12px] font-medium text-tertiary transition-colors hover:text-status-danger"
          >
            {t('Not now')}
          </button>
        </div>
      )}
    </div>
  )
}
