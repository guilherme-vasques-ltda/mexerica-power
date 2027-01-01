// The switches of a linked project: what the Agent may write, and each person's own yes.
import { Link } from 'lucide-react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import type { Consent, IssueSync, LinkState } from '../../../shared/mexerica/project-issues/model'

type Linked = Extract<LinkState, { access: 'ok' }>

function Row({
  title,
  text,
  checked,
  disabled,
  saving,
  nested,
  onChange,
}: {
  title: string
  text: string
  checked: boolean
  disabled: boolean
  saving: boolean
  nested?: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <div
      className={`flex min-h-12 items-center gap-3 py-2 ${nested ? 'ps-4' : ''} ${disabled ? 'opacity-60' : ''}`}
    >
      <div className="flex-1">
        <p className="text-main">{title}</p>
        <p className="text-[12.5px] text-secondary">{text}</p>
      </div>
      <Switch
        checked={checked}
        disabled={disabled}
        saving={saving}
        label={title}
        onChange={onChange}
      />
    </div>
  )
}

export function SettingsDialog({
  state,
  name,
  saving,
  onSync,
  onConsent,
  onCreateConsent,
  onChange,
  onUnlink,
  onClose,
}: {
  state: Linked
  name: string
  saving: boolean
  onSync: (sync: IssueSync) => void
  onConsent: (allowed: boolean) => void
  onCreateConsent: (allowed: boolean) => void
  onChange: () => void
  onUnlink: () => void
  onClose: () => void
}) {
  const { sync } = state.link
  const consent: Consent = state.consent

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Linear in this project')}
      width={540}
      footer={
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          {state.canEdit && (
            <Button variant="ghost" size="sm" disabled={saving} onClick={onUnlink}>
              {t('Unlink from Linear')}
            </Button>
          )}
          <Button size="sm" onClick={onClose}>
            {t('Ready|state')}
          </Button>
        </div>
      }
    >
      <div className="px-5 pb-4">
        {' '}
        <div className="grid gap-1 text-[13px]">
          <div className="flex items-center gap-3 pb-1">
            <Link className="h-4 w-4 shrink-0 text-secondary" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-main">{name}</p>
              {state.link.organization && (
                <p className="truncate text-[12.5px] text-secondary">
                  {t('{name}, in Linear', { name: state.link.organization })}
                </p>
              )}
            </div>
            {state.canEdit && (
              <Button variant="secondary" size="sm" onClick={onChange}>
                {t('Change')}
              </Button>
            )}
          </div>
          <Row
            title={t('The Agent keeps Linear up to date')}
            text={t(
              'It changes the status, comments, links the PR and closes the issue when the change reaches the main version.',
            )}
            checked={sync.enabled}
            disabled={!state.canEdit}
            saving={saving}
            onChange={(enabled) => onSync({ ...sync, enabled })}
          />
          <Row
            nested
            title={t('Create an issue for each new Task')}
            text={t('When a Task starts without an issue. When off, you choose one.')}
            checked={sync.enabled && sync.createIssue}
            disabled={!state.canEdit || !sync.enabled}
            saving={saving}
            onChange={(createIssue) => onSync({ ...sync, createIssue })}
          />
          <Row
            nested
            title={t('Use my account for my Tasks')}
            text={t(
              'The issue shows your name, the Task title and the PR address. Each person chooses their own.',
            )}
            checked={sync.enabled && consent === 'yes'}
            disabled={!sync.enabled || !state.canWrite}
            saving={saving}
            onChange={onConsent}
          />
          {sync.enabled && sync.createIssue && state.create !== undefined && (
            <Row
              nested
              title={t('Create issues in my name')}
              text={t(
                'New Tasks without an issue get one in Linear with the Task title. Each person chooses their own.',
              )}
              checked={consent === 'yes' && state.create === 'yes'}
              disabled={consent !== 'yes' || !state.canWrite}
              saving={saving}
              onChange={onCreateConsent}
            />
          )}
          <p className="pt-1 text-[12.5px] text-secondary">
            {t(
              'This is for what the Agent does on its own. What you change here by hand always goes to Linear.',
            )}
          </p>
        </div>
      </div>
    </Modal>
  )
}
