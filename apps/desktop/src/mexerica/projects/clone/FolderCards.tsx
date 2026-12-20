import { Trash2 } from 'lucide-react'

import { chatTime } from '../../../components/sidebar/chat-preview'
import { Button } from '../../../components/ui/button'
import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'

import { CloneByLink } from './CloneByLink'
import { RepoStates } from './RepoStates'

import type { ThisComputer, ComputerFolders } from '../../../../shared/mexerica/project-folders'
import type { ServerProject } from '../contract'
import type { CloneControl } from './RepoStates'

export function ThisComputerCard({
  teamId,
  project,
  computer,
  busy,
  cloneEnabled,
  onToggleClone,
  onChoose,
  onDefault,
  clone,
  onCloneStarted,
}: {
  teamId: string
  project: ServerProject
  computer: ThisComputer
  busy: boolean
  cloneEnabled: boolean
  onToggleClone: (next: boolean) => void
  onChoose: () => void
  onDefault: () => void
  clone?: CloneControl
  onCloneStarted: () => void
}) {
  const moved = computer.folder === 'moved'

  return (
    <div className="space-y-2 rounded-lg border border-line-control bg-surface-sunken p-3">
      <p className="text-[13px] font-medium text-main">
        {computer.label} · {t('this computer')}
      </p>
      {moved ? (
        <p role="alert" className="text-[12px] text-status-warning">
          {t('The folder moved. Choose it again.')}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {computer.path && (
            <p className="min-w-0 flex-1 truncate text-[12px] text-secondary" title={computer.path}>
              {computer.path}
            </p>
          )}
          <span className="shrink-0 rounded border border-line-control px-1.5 text-[11px] text-secondary">
            {computer.folder === 'default' ? t('Default folder') : t('Chosen folder')}
          </span>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={busy} onClick={onChoose}>
          {moved ? t('Choose again') : t('Choose folder…')}
        </Button>
        {computer.folder !== 'default' && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={onDefault}>
            {t('Use the default folder')}
          </Button>
        )}
      </div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-medium text-main">{t('Clone from the app')}</p>
          <p className="text-[12px] text-tertiary">
            {t('Show buttons to clone repositories on this computer.')}
          </p>
        </div>
        <Switch checked={cloneEnabled} label={t('Clone from the app')} onChange={onToggleClone} />
      </div>
      <RepoStates repos={computer.repos} here clone={moved ? undefined : clone} />
      {!moved && cloneEnabled && project.canEdit && (
        <CloneByLink teamId={teamId} project={project} onCloneStarted={onCloneStarted} />
      )}
    </div>
  )
}

export function OtherComputerCard({
  computer,
  busy,
  onForget,
}: {
  computer: ComputerFolders
  busy: boolean
  onForget: () => void
}) {
  return (
    <div className="space-y-2 rounded-lg border border-line-control bg-surface-sunken p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-main">{computer.label}</p>
          <p className="text-[12px] text-secondary">
            {t('Updated {when}', { when: chatTime(computer.updatedAt) ?? '' })}
          </p>
        </div>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('Forget {name}', { name: computer.label })}
          disabled={busy}
          onClick={onForget}
        >
          <Trash2 className="size-3.5" aria-hidden />
        </Button>
      </div>
      {computer.folder === 'moved' && (
        <p className="text-[12px] text-status-warning">
          {t('The folder moved there. Fix it on that computer.')}
        </p>
      )}
      <RepoStates repos={computer.repos} here={false} />
    </div>
  )
}
