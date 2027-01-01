import { FolderSearch } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { INLINE_LINK } from '../../../components/ui/inline-link'
import { t } from '../../../i18n'
import { ComposerNotice } from '../../composer-notice/ComposerNotice'

import type { FoundControl } from './useFoundFolders'

const short = (fullName: string) => fullName.split('/')[1] ?? fullName

/** What the app linked by itself, said in the conversation with the way back. */
export function FoundLines({ linked, busy, undo }: FoundControl) {
  return linked.map((line) => {
    const repo = short(line.fullName)

    return (
      <p
        key={line.fullName}
        role="status"
        className="my-3 break-words text-center text-[12px] text-tertiary"
      >
        {line.undone ? (
          <>
            {t('{repo} folder unlinked. The files are still on this computer.', { repo })}{' '}
            {t('An answer in progress may use it until it ends.')}
          </>
        ) : (
          <>
            <span title={line.path}>
              {t('I found the {repo} folder on this computer and linked it.', { repo })}
            </span>{' '}
            {line.also && <>{t('The project {name} uses it too.', { name: line.also })} </>}
            <button
              type="button"
              className={INLINE_LINK}
              aria-label={t('Stop using this folder for {repo}', { repo: line.fullName })}
              disabled={busy}
              onClick={() => undo(line)}
            >
              {t('Undo')}
            </button>
          </>
        )}
      </p>
    )
  })
}

/** Two folders or more for one repository: the person says which, one repository at a time. */
export function FoundQuestion({ choices, busy, choose, decline }: FoundControl) {
  const [first] = choices

  if (!first) return null
  const { fullName, folders } = first

  return (
    <ComposerNotice
      icon={FolderSearch}
      announce="status"
      title={t('Which folder should {repo} use?', { repo: short(fullName) })}
      actions={
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => decline(fullName)}>
          {t('None of these')}
        </Button>
      }
    >
      <p>{t('There is more than one on this computer.')}</p>
      <div className="mt-1.5 flex flex-col items-start gap-1">
        {folders.map((path) => (
          <Button
            key={path}
            size="sm"
            variant="secondary"
            className="max-w-full"
            title={path}
            disabled={busy}
            onClick={() => choose({ fullName, path })}
          >
            <bdi dir="ltr" className="truncate">
              {path}
            </bdi>
          </Button>
        ))}
      </div>
    </ComposerNotice>
  )
}
