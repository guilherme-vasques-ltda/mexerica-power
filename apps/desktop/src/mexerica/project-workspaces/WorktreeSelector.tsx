// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { GitBranch } from 'lucide-react'
import { useEffect, useState } from 'react'

import { AppSelect } from '../../components/ui/select.tsx'
import { t } from '../../i18n/index.ts'

import { CopyOptions } from './CopyOptions.tsx'
import { useMultiRepoEnabled } from './multi-repo-preference.ts'
import { PackageRequirementsPicker } from './PackageRequirementsPicker.tsx'
import { workspaceRequest } from './projectWorkspaceClient.ts'
import { needsMoreRepos, newCopySelection, setRepos } from './repo-selection.ts'
import { RepoChecklist } from './RepoChecklist.tsx'
import { useProjectWorkspaces } from './useProjectWorkspaces.ts'

import type { ProjectWorkspace, WorkspaceSelection } from './contract.ts'
import type { ProjectRepository } from './repo-selection.ts'

const slug = /^[a-z0-9_][a-z0-9_-]{0,47}$/i

export function WorktreeSelector({
  teamId,
  folder,
  selection,
  onSelect,
  onCommands,
  disabled,
  preparing,
  active = true,
}: {
  teamId: string
  folder: string
  selection?: WorkspaceSelection
  onSelect: (selection: WorkspaceSelection) => void
  onCommands: (projectId: string) => void
  disabled?: boolean
  preparing?: boolean
  active?: boolean
}) {
  const records = useProjectWorkspaces(teamId)
  const [project, setProject] = useState<ProjectWorkspace | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [repositories, setRepositories] = useState<ProjectRepository[]>([])
  const multiEnabled = useMultiRepoEnabled()

  useEffect(() => {
    let current = true

    void workspaceRequest('project-workspaces:project', teamId, { path: folder })
      .then((result) => {
        if (current) setProject(result)
      })
      .catch(() => {
        if (current) setError(true)
      })

    return () => {
      current = false
    }
  }, [teamId, folder])
  const projectId = project?.id

  useEffect(() => {
    if (!projectId) return
    let current = true

    void workspaceRequest('project-workspaces:repositories', teamId, { path: folder })
      .then((result) => {
        if (current) setRepositories(result)
      })
      .catch(() => {})

    return () => {
      current = false
    }
  }, [teamId, folder, projectId])
  const multi = multiEnabled && repositories.length >= 2
  const folderSelected = !selection || selection.mode === 'folder'

  useEffect(() => {
    if (!active || disabled || !projectId || !folderSelected) return
    void workspaceRequest('project-commands:activate', teamId, { projectId }).catch(() => {})
  }, [active, disabled, folderSelected, projectId, teamId])

  const existing = records.filter(
    (record) =>
      record.projectKey === project?.projectKey && record.state === 'ready' && !record.sessionId,
  )
  const selected =
    selection?.mode === 'existing' ? selection.worktreeId : (selection?.mode ?? 'folder')
  const invalid = selection?.mode === 'worktree' && !slug.test(selection.branchSlug)
  const wholeFolder = !selection || !setRepos(selection, multiEnabled)
  const select = (next: WorkspaceSelection) => {
    const packageSource = selection?.packageSource

    onSelect(packageSource && !next.packageSource ? { ...next, packageSource } : next)
  }

  async function authorize() {
    setBusy(true)
    setError(false)
    try {
      setProject(await workspaceRequest('project-workspaces:authorize', teamId, { path: folder }))
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-secondary">
      <GitBranch aria-hidden className="size-3.5" />
      {project ? (
        <>
          <AppSelect
            size="sm"
            ariaLabel={t('Conversation workspace')}
            disabled={
              disabled ||
              (selected === 'folder' && !project.baseBranch && !multi && !existing.length)
            }
            value={selected}
            options={[
              { value: 'folder', label: t('Current folder') },
              ...(project.baseBranch || multi
                ? [{ value: 'worktree', label: t('New isolated copy') }]
                : []),
              ...existing.map((record) => ({ value: record.id, label: record.branch })),
            ]}
            onValueChange={(value) => {
              if (value === 'folder') select({ mode: 'folder' })
              else if (value === 'worktree') select(newCopySelection(repositories, multi))
              else if (existing.some((record) => record.id === value))
                select({ mode: 'existing', worktreeId: value })
            }}
          />
          <PackageRequirementsPicker
            teamId={teamId}
            source={selection?.packageSource}
            disabled={disabled || preparing}
            onChange={(packageSource) => {
              const { packageSource: _previous, ...base } = selection ?? { mode: 'folder' as const }

              onSelect(packageSource ? { ...base, packageSource } : base)
            }}
          />
          {selection?.mode === 'worktree' && (
            <>
              <input
                className="w-28 rounded border border-line-control bg-surface px-2 py-1 text-main focus:border-line-focus"
                aria-label={t('Isolated copy name')}
                aria-invalid={invalid}
                disabled={disabled}
                maxLength={48}
                value={selection.branchSlug}
                onChange={(event) =>
                  onSelect({ ...selection, branchSlug: event.currentTarget.value })
                }
              />
              {project.baseBranch && wholeFolder && (
                <span>{t('From {branch}', { branch: project.baseBranch })}</span>
              )}
              {project.baseBranch && wholeFolder && (
                <CopyOptions
                  key={JSON.stringify([teamId, project.id])}
                  teamId={teamId}
                  projectId={project.id}
                  selection={selection}
                  onSelect={onSelect}
                  disabled={disabled || preparing}
                />
              )}
              {multi && (
                <RepoChecklist
                  repositories={repositories}
                  selection={selection}
                  disabled={
                    disabled || selection.alternative !== undefined || Boolean(selection.prepare)
                  }
                  onSelect={onSelect}
                />
              )}
              {multi && project.baseBranch && wholeFolder && (
                <span role="status">
                  {t(
                    'With fewer than 2 folders checked, the copy covers the whole project folder.',
                  )}
                </span>
              )}
              {needsMoreRepos(project, selection, multiEnabled) && (
                <span role="alert">
                  {t('Check at least 2 folders to create the isolated copy.')}
                </span>
              )}
            </>
          )}
          <button
            type="button"
            className="rounded px-2 py-1 hover:bg-state-hover"
            disabled={disabled}
            onClick={() => onCommands(project.id)}
          >
            {t('Project commands')}
          </button>
        </>
      ) : (
        <button
          type="button"
          className="rounded px-2 py-1 hover:bg-state-hover"
          disabled={disabled || busy}
          onClick={() => void authorize()}
        >
          {busy ? t('Waiting for folder selection…') : t('Authorize project folder')}
        </button>
      )}
      {preparing && <span role="status">{t('Preparing isolated copy…')}</span>}
      {error && <span role="alert">{t('Could not open the project folder. Try again.')}</span>}
      {invalid && (
        <span role="alert">
          {t(
            'Use letters, numbers, underscores or hyphens. Start with a letter, number or underscore.',
          )}
        </span>
      )}
    </div>
  )
}
