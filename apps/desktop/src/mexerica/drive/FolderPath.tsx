import clsx from 'clsx'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { Fragment, useLayoutEffect, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { folderLabel } from '../files/labels'

import type { DriveMoves } from './useDriveMoves'

type Props = {
  destination?: DriveMoves['destination']
  folder: string
  bot?: boolean
  browseOnly?: boolean
  prominent?: boolean
  rootLabel?: string
  onFolder: (folder: string) => void
}

/** The open folder's path, each level above it a way back. */
export function FolderPath({
  destination,
  folder,
  bot,
  browseOnly,
  prominent,
  rootLabel,
  onFolder,
}: Props) {
  const path = folder ? folder.split('/') : []
  const parent = path.slice(0, -1).join('/')
  const highlight =
    'data-[drop-target]:bg-state-selected data-[drop-target]:ring-2 data-[drop-target]:ring-line-focus'
  const crumbs = [
    { label: rootLabel ?? t('All folders'), folder: '' },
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
    <nav
      aria-label={t('Folders')}
      className={clsx('flex min-w-0 flex-wrap items-center gap-1', !prominent && 'mt-3')}
    >
      {browseOnly && folder && (
        <Button
          {...destination?.(parent)}
          className={highlight}
          size="xs"
          variant="ghost"
          onClick={() => onFolder(parent)}
        >
          {prominent && <ArrowLeft className="size-4 rtl:rotate-180" />}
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
              className={clsx(
                'min-w-0 rounded py-1 break-words outline-none focus-visible:ring-2 focus-visible:ring-line-focus',
                prominent ? 'text-lg font-semibold' : 'px-2 font-medium',
              )}
            >
              {crumb.label}
            </span>
          ) : (
            <Button
              size="xs"
              {...destination?.(crumb.folder)}
              className={clsx('max-w-full truncate', highlight)}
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
