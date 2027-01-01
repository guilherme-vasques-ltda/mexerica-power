import { useEffect, useId, useState } from 'react'

import { Checkbox } from '../../components/ui/checkbox.tsx'
import { AppSelect } from '../../components/ui/select.tsx'
import { t } from '../../i18n/index.ts'

import { workspaceRequest } from './projectWorkspaceClient.ts'

import type { ProjectCommand, WorkspaceSelection } from './contract.ts'

type Selection = Extract<WorkspaceSelection, { mode: 'worktree' }>

export function CopyOptions({
  teamId,
  projectId,
  selection,
  onSelect,
  disabled,
}: {
  teamId: string
  projectId: string
  selection: Selection
  onSelect: (selection: Selection) => void
  disabled?: boolean
}) {
  const alternativeId = useId()
  const [commands, setCommands] = useState<ProjectCommand[]>([])

  useEffect(() => {
    let live = true

    void workspaceRequest('project-commands:list', teamId, { projectId })
      .then((result) => {
        if (live && Array.isArray(result?.commands))
          setCommands(result.commands.filter((c) => !c.keepRunning && !c.autoStart))
      })
      .catch(() => {})

    return () => {
      live = false
    }
  }, [teamId, projectId])

  return (
    <div className="flex basis-full flex-wrap items-center gap-2">
      <div className="flex items-center gap-1">
        <Checkbox
          id={alternativeId}
          disabled={disabled}
          checked={selection.alternative !== undefined}
          onCheckedChange={(checked) =>
            onSelect({ ...selection, alternative: checked ? '' : undefined })
          }
        />
        <label htmlFor={alternativeId}>{t('Send two requests in separate copies')}</label>
      </div>
      {selection.alternative !== undefined && (
        <textarea
          className="basis-full rounded border border-line-control bg-surface p-2 text-main focus:border-line-focus"
          disabled={disabled}
          aria-label={t('Second request')}
          placeholder={t('Second request')}
          rows={2}
          maxLength={8000}
          value={selection.alternative}
          onChange={(e) => onSelect({ ...selection, alternative: e.target.value })}
        />
      )}
      {commands.length > 0 && (
        <div className="flex items-center gap-2">
          {t('Run before starting each copy')}
          <AppSelect
            size="sm"
            ariaLabel={t('Run before starting each copy')}
            disabled={disabled}
            className="max-w-52"
            value={selection.prepare?.id ?? ''}
            options={[
              { value: '', label: t('None') },
              ...commands.map((command) => ({ value: command.id, label: command.name })),
            ]}
            onValueChange={(value) => {
              const command = commands.find((c) => c.id === value)

              onSelect({
                ...selection,
                prepare: command ? { id: command.id, updatedAt: command.updatedAt } : undefined,
              })
            }}
          />
        </div>
      )}
    </div>
  )
}
