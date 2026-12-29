import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { useNow } from '../bot-bridge/stateText'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { validGoalNumber } from './goal-number'

import type { GoalDraft } from './contract'
import type { GoalList } from './queries'

type Choice = { sessionId: string; title: string }
export function GoalForm({
  choices,
  sources,
  pending,
  onSave,
  onClose,
}: {
  choices: Choice[]
  sources: GoalList['sources']
  pending: boolean
  onSave: (draft: GoalDraft) => void
  onClose: () => void
}) {
  const [title, setTitle] = useState('')
  const [sessionId, setSession] = useState('')
  const [origin, setOrigin] = useState('manual')
  const [target, setTarget] = useState('')
  const [direction, setDirection] = useState<GoalDraft['direction']>('at_most')
  const [cadenceMinutes, setCadence] = useState<60 | 1440>(1440)
  const [deadline, setDeadline] = useState('')
  const now = useNow()
  const instant = new Date(deadline)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const valid =
    title.trim() &&
    sessionId &&
    validGoalNumber(target) &&
    instant.getTime() > now + 60_000 &&
    instant.getTime() <= now + 30 * 86_400_000
  const field = `${fieldClass} block h-9 w-full px-3`

  return (
    <Modal
      open
      title={t('Goals')}
      onClose={pending ? undefined : onClose}
      footer={
        <ModalFooter>
          <Button size="sm" variant="ghost" disabled={pending} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            size="sm"
            disabled={!valid || pending}
            onClick={() =>
              onSave({
                title,
                sessionId,
                deadlineAt: instant.toISOString(),
                timeZone,
                target: Number(target),
                direction,
                cadenceMinutes,
                source:
                  origin === 'manual' ? { kind: 'manual' } : { kind: 'overdue', listId: origin },
              })
            }
          >
            {t('Save')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-3 text-[13px] text-secondary">
        <label className="block">
          {t('Name')}
          <input
            className={field}
            value={title}
            maxLength={120}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <AppSelect
          value={sessionId}
          onValueChange={setSession}
          ariaLabel={t('Agent')}
          placeholder={t('Choose a Bot')}
          options={choices.map(({ sessionId: value, title: label }) => ({
            value,
            label: label || t('Untitled'),
          }))}
        />
        <AppSelect
          value={origin}
          onValueChange={setOrigin}
          ariaLabel={t('Source')}
          options={[
            { value: 'manual', label: t('Manual') },
            ...sources.map(({ id, name }) => ({
              value: id,
              label: `${t('My tasks')} · ${name ?? t('Inbox')} · ${t('Overdue')}`,
            })),
          ]}
        />
        <div className="flex flex-wrap gap-2">
          <AppSelect
            value={direction}
            ariaLabel={t('Direction')}
            options={[
              { value: 'at_most', label: '≤' },
              { value: 'at_least', label: '≥' },
            ]}
            onValueChange={(value) => setDirection(value === 'at_least' ? 'at_least' : 'at_most')}
          />
          <label className="grow">
            {t('Goal value')}
            <input
              className={field}
              type="number"
              min={0}
              max={1_000_000}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            />
          </label>
        </div>
        <label className="block">
          {t('Deadline')} · {timeZone}
          <input
            className={field}
            type="datetime-local"
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
          />
        </label>
        {origin !== 'manual' && (
          <AppSelect
            value={String(cadenceMinutes)}
            ariaLabel={t('Repeat')}
            options={[
              { value: '60', label: t('Every hour') },
              { value: '1440', label: t('Daily') },
            ]}
            onValueChange={(value) => setCadence(value === '60' ? 60 : 1440)}
          />
        )}
      </ModalBody>
    </Modal>
  )
}
