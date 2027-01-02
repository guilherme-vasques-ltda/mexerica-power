import clsx from 'clsx'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { RepoLinkActions, RepoLinkPlace } from './RepoLink'

import type { CloneErrorKind, RepoCloneState } from '../../../../shared/mexerica/project-clone'
import type { RepoFolder } from '../../../../shared/mexerica/project-folders'
import type { LinkControl } from './RepoLink'
import type { ReactNode } from 'react'

export type CloneControl = {
  states: RepoCloneState[]
  busy: boolean
  onClone: (fullName: string) => void
  onCancel: (fullName: string) => void
}

function cloneErrorText(kind: CloneErrorKind | undefined) {
  if (kind === 'auth')
    return t(
      "Your GitHub account can't read this repository. Check the connection in GitHub settings.",
    )
  if (kind === 'network') return t("GitHub didn't answer. Check your connection and try again.")
  if (kind === 'not-found') return t("This repository wasn't found on GitHub.")

  return t("Couldn't clone this repository. Try again.")
}

function rowContent(repo: RepoFolder, here: boolean, clone: CloneControl | undefined): ReactNode {
  const status = clone?.states.find((item) => item.fullName === repo.fullName)
  const ready = repo.state === 'ready' || status?.state === 'ready'

  if (ready)
    return (
      <span role="status" aria-live="polite" className="shrink-0 text-secondary">
        {t('Ready')}
      </span>
    )
  if (clone && status?.state === 'cloning')
    return (
      <>
        <span role="status" aria-live="polite" className="shrink-0 text-secondary">
          {t('Cloning…')}
        </span>
        <Button
          size="xs"
          variant="secondary"
          aria-label={t('Stop cloning {repo}', { repo: repo.fullName })}
          disabled={clone.busy}
          onClick={() => clone.onCancel(repo.fullName)}
        >
          {t('Stop')}
        </Button>
      </>
    )
  if (status?.state === 'failed' && status.kind !== 'cancelled')
    return (
      <>
        <span role="status" aria-live="polite" className="min-w-0 text-status-danger">
          {cloneErrorText(status.kind)}
        </span>
        <Button
          size="xs"
          variant="secondary"
          aria-label={t('Try again to clone {repo}', { repo: repo.fullName })}
          disabled={clone?.busy}
          onClick={() => clone?.onClone(repo.fullName)}
        >
          {t('Try again')}
        </Button>
      </>
    )
  const hint =
    here && clone
      ? t('Clone it now, or a task clones it the first time it needs it.')
      : t('A task clones it the first time it needs it.')

  return (
    <>
      <span className="shrink-0 text-tertiary" title={hint}>
        {here ? t('Not cloned here yet') : t('Not cloned there yet')}
      </span>
      {clone && (
        <Button
          size="xs"
          variant="secondary"
          aria-label={t('Clone {repo} now', { repo: repo.fullName })}
          disabled={clone.busy}
          onClick={() => clone.onClone(repo.fullName)}
        >
          {t('Clone now')}
        </Button>
      )}
    </>
  )
}

/** Each repository of a project and, on this computer, what cloning it is doing. */
export function RepoStates({
  repos,
  here,
  clone,
  link,
}: {
  repos: RepoFolder[]
  here: boolean
  clone?: CloneControl
  link?: LinkControl
}) {
  if (repos.length === 0) return null

  return (
    <ul className="space-y-1">
      {repos.map((repo) => (
        <li
          key={repo.fullName}
          className={clsx(
            'flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]',
            repo.linked && 'pb-2',
          )}
        >
          <span className="min-w-0 flex-1 truncate text-secondary">{repo.fullName}</span>
          {rowContent(repo, here, clone)}
          {link && <RepoLinkActions repo={repo} link={link} />}
          {repo.linked && <RepoLinkPlace linked={repo.linked} />}
        </li>
      ))}
    </ul>
  )
}
