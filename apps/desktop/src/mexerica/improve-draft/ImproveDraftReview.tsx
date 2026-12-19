// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlertTriangle, Check, Copy, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { formatCharDelta } from './contract'

import type {
  ImproveDiffLine,
  ImproveDraftView,
  ImproveSecurityStatus,
  ImproveStatus,
  ImproveTarget,
  ImproveTrack,
} from './contract'

type Props = {
  draft: ImproveDraftView
  busy: boolean
  onDecide: (decision: 'approve' | 'reject') => void
  onBack: () => void
}

function trackLabel(track: ImproveTrack) {
  return track === 'workflow'
    ? t('How to work (workflow)|improveDraft')
    : t('Domain knowledge|improveDraft')
}

function targetLabel(target: ImproveTarget) {
  if (target === 'skill') return t('On-demand skill (recommended)|improveDraft')
  if (target === 'keep_base') return t('Keep as is|improveDraft')

  return t('Always-on Bot instructions|improveDraft')
}

function statusLabel(status: ImproveStatus) {
  if (status === 'pending') return t('Pending review|improveDraft')
  if (status === 'approved') return t('Approved|improveDraft')
  if (status === 'rejected') return t('Rejected|improveDraft')

  return t('Kept as is|improveDraft')
}

function securityMeta(status: ImproveSecurityStatus) {
  if (status === 'pass') {
    return {
      label: t('Security: Pass|improveDraft'),
      className: 'border-status-success/30 bg-status-success/10 text-status-success',
      pass: true,
    }
  }
  if (status === 'blocked') {
    return {
      label: t('Security: Blocked|improveDraft'),
      className: 'border-error/30 bg-error/10 text-error',
      pass: false,
    }
  }
  if (status === 'review') {
    return {
      label: t('Security: Needs review|improveDraft'),
      className: 'border-status-warning/30 bg-status-warning/10 text-status-warning',
      pass: false,
    }
  }

  return {
    label: t('Security: Incomplete|improveDraft'),
    className: 'border-status-warning/30 bg-status-warning/10 text-status-warning',
    pass: false,
  }
}

function diffLineClass(kind: ImproveDiffLine['kind']) {
  if (kind === 'add') return 'bg-status-success/10 text-status-success'
  if (kind === 'remove') return 'bg-error/10 text-error'

  return 'text-secondary'
}

function diffPrefix(kind: ImproveDiffLine['kind']) {
  if (kind === 'add') return '+'
  if (kind === 'remove') return '-'

  return ' '
}

function DraftDiffSection({ draft, delta }: { draft: ImproveDraftView; delta: string }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[12px] font-medium text-secondary">
        {t('Diff preview ({delta} chars, +{added} / -{removed} lines)|improveDraft', {
          delta,
          added: String(draft.stats.addedLines),
          removed: String(draft.stats.removedLines),
        })}
      </p>
      {draft.diff.lines.length === 0 ? (
        <p className="rounded-lg border border-line-control bg-surface-muted px-3 py-2 text-[12px] text-secondary">
          {t('No text changes.|improveDraft')}
        </p>
      ) : (
        <div className="max-h-52 overflow-auto rounded-lg border border-line-control font-mono text-[11.5px]">
          {draft.diff.lines.map((line, index) => (
            <div
              key={index}
              className={`whitespace-pre-wrap px-2.5 py-0.5 ${diffLineClass(line.kind)}`}
            >
              {diffPrefix(line.kind)} {line.text}
            </div>
          ))}
        </div>
      )}
      {draft.diff.truncated && (
        <div className="space-y-1.5 pt-1">
          <p className="text-[11px] font-medium text-tertiary">
            {t('Full proposed text (diff preview was truncated)|improveDraft')}
          </p>
          <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line-control bg-surface-muted p-2.5 font-mono text-[11.5px] text-main">
            {draft.proposedText}
          </pre>
        </div>
      )}
    </div>
  )
}

export function ImproveDraftReview({ draft, busy, onDecide, onBack }: Props) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const draftKey = `${draft.id}:${String(draft.revision)}`
  const copied = copiedKey === draftKey
  const security = securityMeta(draft.securityStatus)
  const SecurityIcon = security.pass ? ShieldCheck : ShieldAlert
  const delta = formatCharDelta(draft.stats.charDelta)

  const copyProposed = async () => {
    const clipboard = navigator.clipboard as Clipboard | undefined

    if (!clipboard?.writeText) return
    try {
      await clipboard.writeText(draft.proposedText)
      setCopiedKey(draftKey)
    } catch {
      setCopiedKey(null)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <p className="font-medium break-words text-main">{draft.title}</p>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded border border-line-control bg-surface-muted px-1.5 py-0.5 text-secondary">
              {trackLabel(draft.track)}
            </span>
            <span className="rounded border border-line-control bg-surface-muted px-1.5 py-0.5 text-secondary">
              {targetLabel(draft.target)}
            </span>
            <span className="rounded border border-line-control bg-surface-muted px-1.5 py-0.5 text-main">
              {statusLabel(draft.status)}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 ${security.className}`}
            >
              <SecurityIcon aria-hidden className="size-3" />
              {security.label}
            </span>
          </div>
        </div>
        <Button size="sm" variant="ghost" onClick={onBack}>
          {t('New draft|improveDraft')}
        </Button>
      </div>

      {draft.bloatWarning && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-status-warning/30 bg-status-warning/10 p-2.5 text-[12px] text-status-warning"
        >
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p>
            {t(
              'Always-on instructions are growing large ({delta} chars, {total} total). Consider an on-demand skill instead to save tokens on every turn.|improveDraft',
              { delta, total: String(draft.stats.afterChars) },
            )}
          </p>
        </div>
      )}

      {!security.pass && (
        <div
          role="alert"
          className="rounded-lg border border-error/30 bg-error/10 p-2.5 text-[12px] text-error"
        >
          {t('Approval is disabled until this security check passes ({reason}).|improveDraft', {
            reason: draft.securityReason ?? draft.securityStatus,
          })}
        </div>
      )}

      {draft.advisories.length > 0 && (
        <ul className="list-disc space-y-1 rounded-lg border border-line-control bg-surface-muted py-2 pl-6 pr-3 text-[12px] text-secondary">
          {draft.advisories.map((note, index) => (
            <li key={index}>{note}</li>
          ))}
        </ul>
      )}

      <div className="space-y-1.5 rounded-lg border border-line-control p-2.5 text-[12px]">
        <p className="font-medium text-secondary">{t('Why this change helps|improveDraft')}</p>
        <p className="whitespace-pre-wrap text-main">{draft.rationale}</p>
        <p className="pt-1 font-medium text-secondary">
          {t('Evidence from this conversation|improveDraft')}
        </p>
        <p className="whitespace-pre-wrap text-secondary">{draft.evidence}</p>
      </div>

      <DraftDiffSection draft={draft} delta={delta} />

      {draft.status === 'pending' && (
        <div className="space-y-2 border-t border-line-control pt-3">
          <p className="text-[11.5px] text-secondary">
            {t(
              'Approving records this decision only. Copy and apply the text manually to your Skill or Bot instructions.|improveDraft',
            )}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => onDecide('reject')}
            >
              {t('Reject|improveDraft')}
            </Button>
            <Button size="sm" disabled={busy || !security.pass} onClick={() => onDecide('approve')}>
              {t('Approve draft|improveDraft')}
            </Button>
          </div>
        </div>
      )}

      {draft.status === 'approved' && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-control pt-3">
          <p className="text-[11.5px] text-secondary">
            {t(
              'Approving records this decision only. Copy and apply the text manually to your Skill or Bot instructions.|improveDraft',
            )}
          </p>
          <Button size="sm" variant="secondary" onClick={() => void copyProposed()}>
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? t('Copied|improveDraft') : t('Copy proposed text|improveDraft')}
          </Button>
        </div>
      )}
    </div>
  )
}
