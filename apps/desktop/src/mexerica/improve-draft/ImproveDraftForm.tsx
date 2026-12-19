// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AlertTriangle } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import {
  BOT_INSTRUCTIONS_MAX_GROWTH,
  BOT_INSTRUCTIONS_WARN_TOTAL,
  formatCharDelta,
  IMPROVE_MAX_EVIDENCE,
  IMPROVE_MAX_RATIONALE,
  IMPROVE_MAX_TEXT,
  IMPROVE_MAX_TITLE,
} from './contract'

import type { ImproveDraftCreate, ImproveTarget, ImproveTrack } from './contract'

type Props = {
  busy: boolean
  onSubmit: (input: ImproveDraftCreate) => void
}

function LiveBloatNotice({ delta, total }: { delta: number; total: number }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-status-warning/30 bg-status-warning/10 p-2.5 text-[12px] text-status-warning"
    >
      <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
      <p>
        {t(
          'Always-on instructions are growing large ({delta} chars, {total} total). Consider an on-demand skill instead to save tokens on every turn.|improveDraft',
          { delta: formatCharDelta(delta), total: String(total) },
        )}
      </p>
    </div>
  )
}

export function ImproveDraftForm({ busy, onSubmit }: Props) {
  const [track, setTrack] = useState<ImproveTrack>('workflow')
  const [target, setTarget] = useState<ImproveTarget>('skill')
  const [title, setTitle] = useState('')
  const [rationale, setRationale] = useState('')
  const [evidence, setEvidence] = useState('')
  const [currentText, setCurrentText] = useState('')
  const [proposedText, setProposedText] = useState('')

  const keepingBase = target === 'keep_base'
  const liveDelta = proposedText.length - currentText.length
  const liveBloatWarning =
    target === 'bot_instructions' &&
    (liveDelta > BOT_INSTRUCTIONS_MAX_GROWTH || proposedText.length > BOT_INSTRUCTIONS_WARN_TOTAL)
  const canSubmit =
    Boolean(title.trim() && rationale.trim() && evidence.trim()) &&
    (keepingBase || Boolean(proposedText.trim()))

  const submit = () => {
    if (!canSubmit || busy) return
    onSubmit({
      track,
      target,
      title: title.trim(),
      rationale: rationale.trim(),
      evidence: evidence.trim(),
      currentText,
      proposedText: keepingBase ? currentText : proposedText,
    })
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <span className="block text-[12px] font-medium text-secondary">
            {t('Track|improveDraft')}
          </span>
          <AppSelect
            ariaLabel={t('Track|improveDraft')}
            value={track}
            disabled={busy}
            onValueChange={(next) => setTrack(next as ImproveTrack)}
            options={[
              {
                value: 'workflow',
                label: t('How to work (workflow)|improveDraft'),
                description: t('Step order, checks, tool usage, helper files|improveDraft'),
              },
              {
                value: 'domain',
                label: t('Domain knowledge|improveDraft'),
                description: t('Business rules, quality criteria, definitions|improveDraft'),
              },
            ]}
          />
        </div>
        <div className="space-y-1">
          <span className="block text-[12px] font-medium text-secondary">
            {t('Target|improveDraft')}
          </span>
          <AppSelect
            ariaLabel={t('Target|improveDraft')}
            value={target}
            disabled={busy}
            onValueChange={(next) => setTarget(next as ImproveTarget)}
            options={[
              { value: 'skill', label: t('On-demand skill (recommended)|improveDraft') },
              { value: 'keep_base', label: t('Keep as is|improveDraft') },
              { value: 'bot_instructions', label: t('Always-on Bot instructions|improveDraft') },
            ]}
          />
        </div>
      </div>

      <label className="block space-y-1">
        <span className="text-[12px] font-medium text-secondary">{t('Title|improveDraft')}</span>
        <input
          name="title"
          className={`${fieldClass} h-9 w-full px-3`}
          maxLength={IMPROVE_MAX_TITLE}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>

      <label className="block space-y-1">
        <span className="text-[12px] font-medium text-secondary">
          {t('Why this change helps|improveDraft')}
        </span>
        <textarea
          name="rationale"
          className={`${fieldClass} w-full resize-y p-2.5`}
          rows={2}
          maxLength={IMPROVE_MAX_RATIONALE}
          value={rationale}
          onChange={(event) => setRationale(event.target.value)}
        />
      </label>

      <label className="block space-y-1">
        <span className="text-[12px] font-medium text-secondary">
          {t('Evidence from this conversation|improveDraft')}
        </span>
        <textarea
          name="evidence"
          className={`${fieldClass} w-full resize-y p-2.5`}
          rows={2}
          maxLength={IMPROVE_MAX_EVIDENCE}
          value={evidence}
          onChange={(event) => setEvidence(event.target.value)}
        />
      </label>

      <label className="block space-y-1">
        <span className="text-[12px] font-medium text-secondary">
          {t('Current text|improveDraft')}
        </span>
        <textarea
          name="currentText"
          className={`${fieldClass} w-full resize-y p-2.5 font-mono text-[12px]`}
          rows={3}
          maxLength={IMPROVE_MAX_TEXT}
          value={currentText}
          onChange={(event) => setCurrentText(event.target.value)}
        />
      </label>

      {keepingBase ? (
        <p className="rounded-lg border border-line-control bg-surface-muted px-3 py-2 text-[12px] text-secondary">
          {t(
            'No change will be proposed. This logs why keeping the base as is makes sense.|improveDraft',
          )}
        </p>
      ) : (
        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-secondary">
            {t('Proposed text|improveDraft')}
          </span>
          <textarea
            name="proposedText"
            className={`${fieldClass} w-full resize-y p-2.5 font-mono text-[12px]`}
            rows={4}
            maxLength={IMPROVE_MAX_TEXT}
            value={proposedText}
            onChange={(event) => setProposedText(event.target.value)}
          />
        </label>
      )}

      {liveBloatWarning && <LiveBloatNotice delta={liveDelta} total={proposedText.length} />}

      <div className="flex justify-end">
        <Button size="sm" disabled={!canSubmit || busy} onClick={submit}>
          {keepingBase
            ? t('Record keep as is|improveDraft')
            : t('Create draft for review|improveDraft')}
        </Button>
      </div>
    </div>
  )
}
