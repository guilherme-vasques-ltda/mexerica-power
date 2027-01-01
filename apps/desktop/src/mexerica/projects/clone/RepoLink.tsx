import { Link2 } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import type { RepoFolder } from '../../../../shared/mexerica/project-folders'

export type LinkControl = {
  busy: boolean
  onLocate: (fullName: string) => void
  onUnlink: (fullName: string) => void
}

/** Points a repository to the folder the person already has on this computer. */
export function RepoLinkActions({ repo, link }: { repo: RepoFolder; link: LinkControl }) {
  const { fullName, state, linked } = repo
  const ready = state === 'ready' && !linked?.moved

  return (
    <>
      <Button
        size="xs"
        variant="secondary"
        aria-label={
          ready
            ? t('Change the folder of {repo}', { repo: fullName })
            : t('Locate the folder of {repo}', { repo: fullName })
        }
        disabled={link.busy}
        onClick={() => link.onLocate(fullName)}
      >
        {ready ? t('Change folder…') : t('Locate…')}
      </Button>
      {linked && (
        <Button
          size="xs"
          variant="ghost"
          aria-label={t('Stop using this folder for {repo}', { repo: fullName })}
          disabled={link.busy}
          onClick={() => link.onUnlink(fullName)}
        >
          {t('Unlink')}
        </Button>
      )}
    </>
  )
}

/** Where the linked folder is, and what it leaves out while it is outside the project's. */
export function RepoLinkPlace({ linked }: { linked: NonNullable<RepoFolder['linked']> }) {
  if (linked.moved)
    return (
      <p role="alert" className="w-full text-status-warning">
        {t('The folder is no longer there. Locate it again.')}
      </p>
    )

  return (
    <div className="w-full min-w-0 space-y-0.5 text-tertiary">
      <p className="flex min-w-0 items-center gap-1" title={linked.path}>
        <Link2 className="size-3.5 shrink-0 text-action-primary" aria-hidden />
        <span className="min-w-0 truncate">{linked.path}</span>
      </p>
      <p>{t('Isolated copies and undo leave this folder out.')}</p>
    </div>
  )
}
