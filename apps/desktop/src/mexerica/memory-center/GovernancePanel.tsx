// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { locale, t } from '../../i18n'
import { DetailBlock } from '../../views/memories/DetailBlocks'

import { Expiry } from './Controls'
import { expiration, localTime } from './dates'
import { needsCheck } from './freshness'
import { History } from './History'
import { memoryOriginLabel } from './labels'
import { useCenterWrite } from './queries'

import type { AgentMemoryItem, AgentMemoryScope } from '../../api'
import type { CenterCommand, Governance, MemoryChange } from './contract'
import type { Owner } from './queries'

type Props = {
  owner: Owner
  scope: AgentMemoryScope
  memory: AgentMemoryItem
  governance: Governance
  removed: boolean
  canManage: boolean
}

function validCorrection(text: string, original: string) {
  return text.trim().length > 0 && text.trim() !== original && text.length <= 2000
}

function GovernanceActions({ owner, scope, memory, governance, removed }: Props) {
  const [mode, setMode] = useState<'correct' | 'validity' | 'forget' | null>(null)
  const [text, setText] = useState(memory.text)
  const [until, setUntil] = useState(localTime(governance.validUntil))
  const write = useCenterWrite<Extract<CenterCommand, { op: 'manage' }>>(owner)
  const { revision } = governance
  // An old "Useful" no longer counts, so pressing it again renews instead of clearing it.
  const feedback = needsCheck(governance) ? null : governance.feedback
  const send = (change: MemoryChange) =>
    write.mutate(
      { op: 'manage', scope, id: memory.id, revision, change },
      { onSuccess: () => setMode(null) },
    )
  const busy = write.isPending
  const validUntil = expiration(until)
  const choices = [
    { value: 'useful', label: t('Useful') },
    { value: 'wrong', label: t('Incorrect') },
  ] as const

  return (
    <div className="space-y-2">
      {!removed && !mode && (
        <div className="flex flex-wrap items-center gap-1">
          {choices.map(({ value, label }) => (
            <Button
              key={value}
              size="xs"
              aria-pressed={feedback === value}
              variant={feedback === value ? 'primary' : 'secondary'}
              disabled={busy}
              onClick={() =>
                send({ action: 'feedback', feedback: feedback === value ? null : value })
              }
            >
              {label}
            </Button>
          ))}
          <Button variant="ghost" size="xs" disabled={busy} onClick={() => setMode('correct')}>
            {t('Correct')}
          </Button>
          <Button variant="ghost" size="xs" disabled={busy} onClick={() => setMode('validity')}>
            {t('Validity')}
          </Button>
        </div>
      )}
      {mode === 'correct' && (
        <>
          <textarea
            className={`${fieldClass} resize-y py-2`}
            aria-label={t('Corrected text')}
            rows={4}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {scope === 'personal' && (
            <p className="text-xs text-secondary">
              {t('Correcting a memory turns off automatic recall for it.')}
            </p>
          )}
          <Button
            size="xs"
            disabled={busy || !validCorrection(text, memory.text)}
            onClick={() => send({ action: 'correct', text: text.trim() })}
          >
            {t('Save correction')}
          </Button>
        </>
      )}
      {mode === 'validity' && (
        <>
          <Expiry value={until} onChange={setUntil} />
          {validUntil === undefined && (
            <p role="alert" className="text-xs text-status-danger">
              {t('Choose a future date or clear the field.')}
            </p>
          )}
          <Button
            size="xs"
            disabled={
              busy || validUntil === undefined || until === localTime(governance.validUntil)
            }
            onClick={() => {
              if (validUntil !== undefined) send({ action: 'validity', validUntil })
            }}
          >
            {t('Save validity')}
          </Button>
        </>
      )}
      {(mode === 'correct' || mode === 'validity') && (
        <Button
          variant="ghost"
          size="xs"
          disabled={busy}
          onClick={() => {
            setMode(null)
            setText(memory.text)
            setUntil(localTime(governance.validUntil))
          }}
        >
          {t('Cancel')}
        </Button>
      )}
      {!mode && (
        <div>
          <Button
            variant="ghost"
            className="text-status-danger"
            size="xs"
            disabled={busy}
            onClick={() => setMode('forget')}
          >
            {t('Forget permanently')}
          </Button>
        </div>
      )}
      {mode === 'forget' && (
        <AppAlertDialog
          open
          destructive
          title={t('Forget permanently')}
          description={t(
            'This erases the memory and its history and blocks automatic re-entry. You cannot undo this.',
          )}
          confirmLabel={t('Erase permanently')}
          onConfirm={() => send({ action: 'forget' })}
          onClose={() => setMode(null)}
        />
      )}
    </div>
  )
}

export function GovernancePanel(props: Props) {
  const { governance, owner, scope, memory, canManage, removed } = props
  const [history, setHistory] = useState(false)
  const confidence = { confirmed: t('Confirmed'), contested: t('Contested'), unrated: t('Unrated') }
  const until = governance.validUntil

  return (
    <DetailBlock label={t('Origin and confidence')}>
      <p>
        {memoryOriginLabel(governance.origin)} · {confidence[governance.confidence]} · v
        {governance.revision}
      </p>
      {until && (
        <p className="text-secondary">
          {governance.expired ? t('Expired') : t('Valid until')} ·{' '}
          {new Date(until).toLocaleString(locale)}
        </p>
      )}
      {!removed && needsCheck(governance) && (
        <p className="text-status-warning">
          {t('Not confirmed for more than {days} days.', {
            days: String(governance.staleAfterDays),
          })}{' '}
          {canManage &&
            t('If it still holds, mark it “{useful}”. Otherwise, correct it or set a validity.', {
              useful: t('Useful'),
            })}
        </p>
      )}
      {canManage && (
        <Button
          size="xs"
          variant="ghost"
          aria-expanded={history}
          onClick={() => setHistory(!history)}
        >
          {history ? t('Hide history') : t('Version history')}
        </Button>
      )}
      {canManage && history && (
        <History
          key={JSON.stringify([owner.teamId, owner.userId, scope, memory.id])}
          owner={owner}
          scope={scope}
          id={memory.id}
        />
      )}
      {canManage && <GovernanceActions {...props} />}
    </DetailBlock>
  )
}
