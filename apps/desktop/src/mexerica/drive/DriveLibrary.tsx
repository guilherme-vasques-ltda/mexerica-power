// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { RefreshCw } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'

import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { DRIVE_NAV_ITEMS } from '../../lib/teamOverviewNav'

import { PublicLinksButton } from '../public-links/PublicLinksButton'

import { CreateDocument } from './CreateDocument'
import { TeamPlaceNotice } from './DrivePlace'
import { DriveShortcuts } from './DriveShortcuts'
import { DriveToolbar } from './DriveToolbar'
import { scopeOptions, targetKey } from './library'
import { LibraryActions } from './LibraryActions'
import { Filters } from './LibraryFilters'
import { Empty, LibraryRows } from './LibraryRows'
import { libraryItems, lockedRoots } from './listing'
import { useDriveLibrary } from './useDriveLibrary'
import { useDriveMoves } from './useDriveMoves'
import { useDriveUpload } from './useDriveUpload'
import { useItemActions } from './useItemActions'
import { usePublicLinks } from './usePublicLinks'

import type { DrivePage } from '../../lib/teamOverviewNav'
import type { DriveChoices, DriveDoc } from './contract'
import type { Source } from './CreateDocument'
import type { Location } from './library'
import type { Order, Row, View } from './listing'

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

const VIEW_KEY = 'mexerica.drive.view'

export function DriveLibrary(props: Props) {
  const { page, teamId, choices, location, onLocation, onNavigate, userId, onCreated, rail } = props
  const [source, setSource] = useState<Source | null>(null)
  const drive = page === 'team.drive'
  const [view, setView] = useState<View>(() =>
    readLocalStorage(VIEW_KEY) === 'list' ? 'list' : 'grid',
  )
  const [preferredOrder, setOrder] = useState<Order>('name')
  const title = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    if (rail) title.current?.focus()
  }, [rail])
  const {
    rows,
    lockedFolders,
    fileLinks,
    entries,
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
  const count = rows.folders.length + rows.docs.length + rows.files.length
  const empty = count === 0
  const hasFiles = rows.files.length > 0
  const hasDates = hasFiles || rows.docs.length > 0
  const order =
    (preferredOrder === 'size' && !hasFiles) || (preferredOrder === 'modified' && !hasDates)
      ? 'name'
      : preferredOrder
  const trash = location.category === 'trash'
  const canCreate = page !== 'team.drive' || (location.category === 'active' && !readOnly)
  const openFolder = (name: string) =>
    onLocation({ ...location, folder: folder ? `${folder}/${name}` : name, search: '' })
  const upload = useDriveUpload({ teamId, userId, target, folder })
  const locked = lockedRoots(location, lockedFolders)
  const items = useItemActions({
    locked,
    fileLinks,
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
  const options = scopeOptions(choices)
  const links = usePublicLinks(teamId, userId, drive ? target : null).data
  const linked = new Set(links?.map(({ kind, item }) => `${kind}:${item}`))
  const publicKey = ({ file, doc, name }: Row) => {
    if (file) return `file:${file.id}`
    if (doc) return `document:${doc.id}`

    return folder ? `folder:${folder}/${name}` : `folder:${name}`
  }
  const listing = drive
    ? libraryItems(rows, location, options, userId, wiki, order, locked).map((row) => ({
        ...row,
        isPublic: linked.has(publicKey(row)),
      }))
    : []
  const moves = useDriveMoves({
    teamId,
    location,
    rows: loading || failed ? [] : listing,
    send: drive && canUpload && !failed && !loading ? upload.send : undefined,
    folders: Boolean(items.onNewFolder),
    refresh: items.refresh,
  })
  const actions = (short?: boolean) => (
    <LibraryActions
      compact={drive && !short}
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
      {...(drive && moves.destination(folder, true))}
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          moves.selected.length &&
          // A dialog opened from here is not inside it, and Escape is the dialog's.
          event.currentTarget.contains(event.target as Node) &&
          !event.defaultPrevented
        ) {
          event.stopPropagation()
          moves.clear()
        }
      }}
      className="@container min-h-0 flex-1 overflow-y-auto text-[13px] data-[drop-target]:ring-2 data-[drop-target]:ring-line-focus data-[drop-target]:ring-inset"
    >
      <div className="mx-auto max-w-6xl px-4 pb-10 @2xl:px-8">
        <header className="flex flex-wrap items-center justify-between gap-3 pb-5 pt-6">
          {rail ? (
            <h1
              ref={title}
              tabIndex={-1}
              className="rounded text-[22px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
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
          {!wiki && (
            <div className="flex flex-wrap items-center gap-2">
              {drive && (
                <PublicLinksButton teamId={teamId} userId={userId} initialTarget={target} />
              )}
              {actions()}
            </div>
          )}
        </header>
        {teamNotice && <TeamPlaceNotice />}
        <Filters {...props} />
        {drive && <DriveShortcuts teamId={teamId} location={location} />}
        {drive ? (
          <DriveToolbar
            teamId={teamId}
            userId={userId}
            moves={moves}
            duplicating={items.duplicating}
            location={location}
            count={loading || failed ? undefined : count}
            hasFiles={hasFiles}
            hasDates={hasDates}
            view={view}
            order={order}
            onView={(next) => {
              writeLocalStorage(VIEW_KEY, next)
              setView(next)
            }}
            onOrder={setOrder}
            onLocation={onLocation}
            onRefresh={refresh}
          />
        ) : (
          <div className="mt-5 flex items-center justify-between px-3 pb-2 text-xs text-secondary">
            <span>{wiki ? t('Published pages') : t('Name')}</span>
            <IconButton label={t('Refresh')} icon={<RefreshCw />} onClick={refresh} />
          </div>
        )}
        {failed && (
          <p className="py-3 text-secondary" role="alert">
            {t('Some items could not be loaded.')}{' '}
            <Button size="xs" variant="ghost" onClick={refresh}>
              {t('Retry')}
            </Button>
          </p>
        )}
        {loading && !failed && (
          <div className="text-secondary" role="status">
            <span className="sr-only">{t('Loading…')}</span>
            <div
              aria-hidden
              className={clsx(
                'grid gap-4 motion-safe:animate-pulse',
                drive && view === 'grid' && '@sm:grid-cols-2 @3xl:grid-cols-3',
              )}
            >
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className={clsx(
                    'rounded-xl bg-surface-muted',
                    drive && view === 'grid' ? 'h-32' : 'h-12',
                  )}
                />
              ))}
            </div>
          </div>
        )}
        {!loading && !failed && empty && (
          <Empty search={location.search} wiki={wiki} trash={trash}>
            {!wiki && !trash && canCreate && actions(true)}
          </Empty>
        )}
        {!loading && !failed && !empty && (
          <LibraryRows
            key={JSON.stringify([targetKey(target), folder, location.category, location.search])}
            display={
              drive ? { view, listing, moves, teamId, entries, users: choices.users } : undefined
            }
            rows={rows}
            location={location}
            options={options}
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
