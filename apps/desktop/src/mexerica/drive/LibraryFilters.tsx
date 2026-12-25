// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Search, SlidersHorizontal, UserRound, Users, Bot } from 'lucide-react'

import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { FolderPath } from './FolderPath'
import { scopeOptions, targetKey } from './library'

import type { DriveChoices } from './contract'
import type { Location } from './library'
import type { DrivePage } from '../../lib/teamOverviewNav'

export function Filters({
  choices,
  location,
  page,
  onLocation,
  rail,
}: {
  choices: DriveChoices
  location: Location
  page: DrivePage
  onLocation: (next: Location) => void
  rail?: boolean
}) {
  const { target, folder, search, category } = location
  const drive = page === 'team.drive'
  const options = scopeOptions(choices).map((option) => {
    const Icon =
      option.target.scope === 'personal' ? UserRound : option.target.scope === 'bot' ? Bot : Users

    return {
      ...option,
      label: drive ? (
        <span className="flex items-center gap-2">
          <Icon className="size-4 shrink-0 text-tertiary" />
          <span className="truncate">{option.label}</span>
        </span>
      ) : (
        option.label
      ),
    }
  })
  const categories: { value: Location['category']; label: string }[] = [
    { value: 'active', label: t('Active') },
    { value: 'templates', label: t('Templates') },
    { value: 'archived', label: t('Archived') },
    ...(page === 'team.drive' ? [{ value: 'trash' as const, label: t('Trash') }] : []),
  ]

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup
          className={clsx(
            'flex min-w-0 items-center gap-2 rounded-[10px] bg-surface-canvas px-3 placeholder:text-tertiary',
            drive ? 'h-9 basis-full @2xl:basis-0 @2xl:grow-[3]' : 'h-8 basis-full @2xl:flex-1',
          )}
        >
          <Search className="size-4 shrink-0 text-tertiary" />
          <InputGroupInput
            className="placeholder:text-tertiary"
            type="search"
            maxLength={256}
            aria-label={t('Search')}
            value={search}
            placeholder={
              page === 'team.drive'
                ? t('Search documents and files in this folder')
                : t('Search documents')
            }
            onChange={(event) => onLocation({ ...location, search: event.target.value })}
          />
        </InputGroup>
        {page !== 'team.wiki' && (
          <AppSelect
            size={drive ? 'md' : 'sm'}
            className="min-w-0 flex-1 @2xl:max-w-48"
            ariaLabel={t('Location')}
            options={
              page === 'team.drive'
                ? options
                : [{ label: t('All locations'), value: 'all' }, ...options]
            }
            value={targetKey(target)}
            onValueChange={(value) =>
              onLocation({
                ...location,
                target: options.find((item) => item.value === value)?.target ?? null,
                folder: '',
                search: '',
              })
            }
          />
        )}
        {page !== 'team.wiki' && (
          <AppSelect
            size={drive ? 'md' : 'sm'}
            className="min-w-0 flex-1 @2xl:max-w-40"
            ariaLabel={t('Status')}
            options={
              drive
                ? categories.map((option) => ({
                    ...option,
                    label: (
                      <span className="flex items-center gap-2">
                        <SlidersHorizontal className="size-3.5 shrink-0 text-tertiary" />
                        <span className="truncate">{option.label}</span>
                      </span>
                    ),
                  }))
                : categories
            }
            value={category}
            onValueChange={(value) =>
              onLocation({
                ...location,
                category: categories.find((item) => item.value === value)?.value ?? 'active',
                folder: '',
                search: '',
              })
            }
          />
        )}
      </div>
      {!drive && (
        <FolderPath
          folder={folder}
          bot={target?.scope === 'bot'}
          browseOnly={rail}
          onFolder={(folder) => onLocation({ ...location, folder, search: '' })}
        />
      )}
    </>
  )
}
