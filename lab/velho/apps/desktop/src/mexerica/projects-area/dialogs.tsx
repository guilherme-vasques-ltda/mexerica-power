// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChevronRight, FolderOpen } from 'lucide-react'
import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { GROUP_NAME_MAX } from '../projects/area-contract'
import { deleteGroup } from '../projects/client'

import type { ServerProject } from '../projects/contract'

export function Crumbs({
  project,
  group,
  onNavigate,
}: {
  project?: ServerProject
  group?: string
  onNavigate: (filter: string) => void
}) {
  return (
    <nav className="projects-crumbs" aria-label={t('Projects')}>
      <FolderOpen aria-hidden className="size-4 text-tertiary" />
      <button type="button" onClick={() => onNavigate('')}>
        {t('Projects')}
      </button>
      {project && (
        <>
          <ChevronRight aria-hidden className="size-3.5 text-tertiary" />
          <button type="button" onClick={() => onNavigate(project.id)}>
            {project.name}
          </button>
        </>
      )}
      {group && (
        <>
          <ChevronRight aria-hidden className="size-3.5 text-tertiary" />
          <span>{group}</span>
        </>
      )}
    </nav>
  )
}

export function NameDialog({
  title,
  initial,
  onSave,
  onClose,
}: {
  title: string
  initial: string
  onSave: (name: string) => Promise<unknown>
  onClose: () => void
}) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  const valid = name.trim().length > 0 && name.trim().length <= GROUP_NAME_MAX

  return (
    <Modal open onClose={onClose} title={title}>
      <form
        className="space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault()
          if (!valid || busy) return
          setBusy(true)
          void onSave(name.trim())
            .then(onClose)
            .catch((error: unknown) =>
              toast.apiError(t('Could not save the group'), error, {
                fallback: t('Check your connection and try again.'),
              }),
            )
            .finally(() => setBusy(false))
        }}
      >
        <label className="block text-sm">
          <span className="mb-1.5 block text-tertiary">{t('Group name')}</span>
          <input
            autoFocus
            className="projects-input focus:border-line-strong focus:outline-none"
            value={name}
            maxLength={GROUP_NAME_MAX}
            placeholder={t('For example: Front end refactor')}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" type="button" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" type="submit" disabled={!valid || busy}>
            {t('Save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function DeleteGroupDialog({
  teamId,
  projectId,
  groupId,
  onClose,
  onDeleted,
}: {
  teamId: string
  projectId: string
  groupId: string
  onClose: () => void
  onDeleted: () => Promise<unknown>
}) {
  return (
    <Modal open onClose={onClose} title={t('Delete group')}>
      <div className="space-y-4 p-5 text-sm">
        <p>{t('The tasks stay; they go back to Loose. Nothing is stopped or sent.')}</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() =>
              void deleteGroup(teamId, projectId, groupId)
                .then(onDeleted)
                .catch((error: unknown) => toast.apiError(t('Could not delete the group'), error))
            }
          >
            {t('Delete group')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
