import { useEffect, useState } from 'react'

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
      <label className="flex items-center gap-1">
        <input
          type="checkbox"
          disabled={disabled}
          checked={selection.alternative !== undefined}
          onChange={(e) =>
            onSelect({ ...selection, alternative: e.target.checked ? '' : undefined })
          }
        />
        {t('Send two requests in separate copies')}
      </label>
      {selection.alternative !== undefined && (
        <textarea
          className="basis-full rounded border border-line-control bg-surface p-2 text-main"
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
        <label className="flex items-center gap-2">
          {t('Run before starting each copy')}
          <select
            disabled={disabled}
            className="max-w-52 rounded bg-surface p-1 text-main"
            value={selection.prepare?.id ?? ''}
            onChange={(e) => {
              const command = commands.find((c) => c.id === e.target.value)

              onSelect({
                ...selection,
                prepare: command ? { id: command.id, updatedAt: command.updatedAt } : undefined,
              })
            }}
          >
            <option value="">{t('None')}</option>
            {commands.map((command) => (
              <option key={command.id} value={command.id}>
                {command.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}
