// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { RefreshCw, Search } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { DRIVE_NAV_ITEMS } from '../../lib/teamOverviewNav'

import { CreateDocument } from './CreateDocument'
import { TeamPlaceNotice } from './DrivePlace'
import { FolderPath } from './FolderPath'
import { scopeOptions, targetKey } from './library'
import { LibraryActions } from './LibraryActions'
import { Empty, LibraryRows } from './LibraryRows'
import { useDriveLibrary } from './useDriveLibrary'
import { useDriveUpload, useFileDrop } from './useDriveUpload'
import { useItemActions } from './useItemActions'

import type { DriveChoices, DriveDoc } from './contract'
import type { Source } from './CreateDocument'
import type { Location } from './library'
import type { DrivePage } from '../../lib/teamOverviewNav'

type Props = {
  page: DrivePage
  userId: string
  teamId: string
  choices: DriveChoices
  location: Location
  onLocation: (next: Location) => void
  onNavigate: (page: DrivePage, id?: string) => void
  onCreated: (doc: DriveDoc) => void
  onShare: (id: string) => void
  /** Opened from the main rail: its own title, and the path always in view. */
  rail?: boolean
  /** The team's documents are on this person's own computer (MEP-427). */
  teamOnComputer?: boolean
}

function Filters({
  choices,
  location,
  page,
  onLocation,
  rail,
}: Pick<Props, 'choices' | 'location' | 'page' | 'onLocation' | 'rail'>) {
  const { target, folder, search, category } = location
  const options = scopeOptions(choices)
  const categories: { value: Location['category']; label: string }[] = [
    { value: 'active', label: t('Active') },
    { value: 'templates', label: t('Templates') },
    { value: 'archived', label: t('Archived') },
    ...(page === 'team.drive' ? [{ value: 'trash' as const, label: t('Trash') }] : []),
  ]

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {page !== 'team.wiki' && (
          <AppSelect
            size="sm"
            className="w-48 max-w-full"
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
            size="sm"
            className="w-36 max-w-full"
            ariaLabel={t('Status')}
            options={categories}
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
        <InputGroup className="flex h-8 min-w-40 flex-1 items-center gap-2 rounded-md border border-line-control bg-surface px-2.5">
          <Search className="size-3.5 shrink-0 text-tertiary" />
          <InputGroupInput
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
      </div>
      <FolderPath
        folder={folder}
        bot={target?.scope === 'bot'}
        browseOnly={rail}
        onFolder={(folder) => onLocation({ ...location, folder, search: '' })}
      />
    </>
  )
}

export function DriveLibrary(props: Props) {
  const { page, teamId, choices, location, onLocation, onNavigate, userId, onCreated, rail } = props
  const [source, setSource] = useState<Source | null>(null)
  const title = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    if (rail) title.current?.focus()
  }, [rail])
  const {
    rows,
    refresh,
    loading,
    failed,
    wiki,
    canWrite,
    canUpload,
    readOnly,
    downloading,
    onDownload,
  } = useDriveLibrary(props)
  const { target, folder } = location
  const bot = page === 'team.drive' && target?.scope === 'bot' ? target.ref : undefined
  const empty = !rows.folders.length && !rows.files.length && !rows.docs.length
  const trash = location.category === 'trash'
  const canCreate = page !== 'team.drive' || (location.category === 'active' && !readOnly)
  const openFolder = (name: string) =>
    onLocation({ ...location, folder: folder ? `${folder}/${name}` : name, search: '' })
  const upload = useDriveUpload({ teamId, userId, target, folder })
  const drop = useFileDrop(canUpload, upload.send)
  const items = useItemActions({
    teamId,
    userId,
    location,
    folders: rows.folders,
    canWrite,
    onFolder: openFolder,
    onOpen: (id) => onNavigate(page, id),
    onShare: props.onShare,
    onDownload,
  })
  const actions = (short?: boolean) => (
    <LibraryActions
      short={short}
      teamId={teamId}
      bot={bot}
      upload={canUpload ? upload : undefined}
      canCreate={canCreate}
      onNewFolder={items.onNewFolder}
      onRefresh={refresh}
      onCreate={setSource}
    />
  )
  const teamNotice =
    props.teamOnComputer && page === 'team.documents' && (!target || target.scope === 'team')

  return (
    <div
      {...drop.zone}
      className={clsx(
        'min-h-0 flex-1 overflow-y-auto text-[13px]',
        drop.over && 'ring-2 ring-line-focus ring-inset',
      )}
    >
      <div className="mx-auto max-w-5xl px-5 pb-10">
        <header className="flex flex-wrap items-center justify-between gap-3 py-5">
          {rail ? (
            <h1
              ref={title}
              tabIndex={-1}
              className="rounded text-xl font-semibold focus-visible:ring-2 focus-visible:ring-line-focus"
            >
              {t('Drive')}
            </h1>
          ) : (
            <nav className="flex flex-wrap items-center gap-1" aria-label={t('Drive')}>
              {DRIVE_NAV_ITEMS.map(({ key, icon: Icon, label }) => (
                <Button
                  key={key}
                  size="sm"
                  variant={page === key ? 'secondary' : 'ghost'}
                  aria-current={page === key ? 'page' : undefined}
                  onClick={() => onNavigate(key)}
                >
                  <Icon className="size-4" />
                  {label}
                </Button>
              ))}
            </nav>
          )}
          {!wiki && actions()}
        </header>
        {teamNotice && <TeamPlaceNotice />}
        <Filters {...props} />
        <div className="mt-5 flex items-center justify-between border-b border-line-control px-3 pb-2 text-xs text-secondary">
          <span>{wiki ? t('Published pages') : t('Name')}</span>
          <IconButton label={t('Refresh')} icon={<RefreshCw />} onClick={refresh} />
        </div>
        {failed && (
          <p className="py-3 text-secondary" role="alert">
            {t('Some items could not be loaded.')}{' '}
            <Button size="xs" variant="ghost" onClick={refresh}>
              {t('Retry')}
            </Button>
          </p>
        )}
        {loading && (
          <p className="p-3 text-secondary" role="status">
            {t('Loading…')}
          </p>
        )}
        {!loading && !failed && empty && (
          <Empty search={location.search} wiki={wiki} trash={trash}>
            {!wiki && !trash && canCreate && actions(true)}
          </Empty>
        )}
        {(!rail || (!loading && !failed)) && (
          <LibraryRows
            rows={rows}
            location={location}
            options={scopeOptions(choices)}
            userId={userId}
            wiki={wiki}
            onFolder={openFolder}
            onOpen={(id) => onNavigate(page, id)}
            onTemplate={(entry) => setSource({ kind: 'template', entry })}
            downloading={downloading}
            onDownload={onDownload}
            {...(wiki ? {} : items.rows)}
          />
        )}
        {items.dialogs}
        {source && (
          <CreateDocument
            teamId={teamId}
            source={source}
            choices={choices}
            folder={folder}
            target={target}
            onCreated={onCreated}
            onClose={() => setSource(null)}
          />
        )}
      </div>
    </div>
  )
}
