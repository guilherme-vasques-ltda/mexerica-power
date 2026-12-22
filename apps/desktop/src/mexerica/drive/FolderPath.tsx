import { ChevronRight } from 'lucide-react'
import { Fragment, useLayoutEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { folderLabel } from '../files/labels'

type Props = {
  folder: string
  bot?: boolean
  browseOnly?: boolean
  onFolder: (folder: string) => void
}

/** The open folder's path, each level above it a way back. */
export function FolderPath({ folder, bot, browseOnly, onFolder }: Props) {
  const path = folder ? folder.split('/') : []
  const crumbs = [
    { label: t('All folders'), folder: '' },
    ...path.map((name, index) => ({
      label: index === 0 && bot ? folderLabel(name) : name,
      folder: path.slice(0, index + 1).join('/'),
    })),
  ]
  const currentFolder = useRef<HTMLSpanElement>(null)
  const previousFolder = useRef(folder)

  useLayoutEffect(() => {
    if (browseOnly && folder !== previousFolder.current) currentFolder.current?.focus()
    previousFolder.current = folder
  }, [browseOnly, folder])

  if (!browseOnly && !path.length) return null

  return (
    <nav aria-label={t('Folders')} className="mt-3 flex flex-wrap items-center gap-1">
      {browseOnly && folder && (
        <Button size="xs" variant="ghost" onClick={() => onFolder(path.slice(0, -1).join('/'))}>
          {t('Back')}
        </Button>
      )}
      {crumbs.map((crumb, index) => (
        <Fragment key={crumb.folder}>
          {index > 0 && (
            <ChevronRight aria-hidden className="size-3 text-tertiary rtl:rotate-180" />
          )}
          {browseOnly && crumb.folder === folder ? (
            <span
              ref={currentFolder}
              aria-current="location"
              tabIndex={-1}
              className="rounded px-2 py-1 font-medium break-all focus-visible:ring-2 focus-visible:ring-line-focus"
            >
              {crumb.label}
            </span>
          ) : (
            <Button
              size="xs"
              className="max-w-full truncate"
              variant="ghost"
              onClick={() => onFolder(crumb.folder)}
            >
              {crumb.label}
            </Button>
          )}
        </Fragment>
      ))}
    </nav>
  )
}
