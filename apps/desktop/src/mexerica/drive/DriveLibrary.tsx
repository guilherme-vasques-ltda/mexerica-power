// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useMutation, useQuery } from '@tanstack/react-query'
import { ChevronRight, RefreshCw, Search } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { useDebouncedValue } from '../../components/agent/panel/historyPageHooks'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { DRIVE_NAV_ITEMS } from '../../lib/teamOverviewNav'
import { folderLabel } from '../files/labels'

import { DRIVE_RECHECK_MS, recheckDriveBrowser } from './browser'
import { downloadDriveFile, listDocuments, listDriveFiles } from './client'
import { CreateDocument } from './CreateDocument'
import { TeamPlaceNotice } from './DrivePlace'
import { browse, canListFiles, scopeOptions, targetKey } from './library'
import { LibraryActions } from './LibraryActions'
import { Empty, LibraryRows } from './LibraryRows'

import type { DriveChoices, DriveDoc, DriveTarget } from './contract'
import type { Source } from './CreateDocument'
import type { Location } from './library'
import type { DrivePage } from '../../lib/teamOverviewNav'
import type { StoredFile } from '../files/contract'

type Props = {
  page: DrivePage
  userId: string
  teamId: string
  choices: DriveChoices
  location: Location
  onLocation: (next: Location) => void
  onNavigate: (page: DrivePage, id?: string) => void
  onCreated: (doc: DriveDoc) => void
  browseOnly?: boolean
  /** The team's documents are on this person's own computer (MEP-427). */
  teamOnComputer?: boolean
}

function useLibrary({ teamId, userId, page, location, browseOnly }: Props) {
  const { folder, target } = location
  const key = [...queryKeys.team(teamId), 'drive', userId]
  const wiki = page === 'team.wiki'
  const query = useDebouncedValue(wiki ? location.search : '', 220)
  const docs = useQuery(
    {
      queryKey: [...key, 'list', wiki, query],
      queryFn: () => listDocuments(teamId, wiki, query),
      staleTime: 0,
      gcTime: 0,
      refetchInterval: browseOnly ? DRIVE_RECHECK_MS : false,
      ...(browseOnly ? { retry: false } : {}),
    },
    queryClient,
  )
  const showFiles = page === 'team.drive' && canListFiles(location)
  const files = useQuery(
    {
      queryKey: [...key, browseOnly ? 'browser-files' : 'files', target, folder],
      queryFn: () => listDriveFiles(teamId, target!, folder, browseOnly),
      enabled: showFiles,
      staleTime: 0,
      gcTime: 0,
      ...(browseOnly ? { retry: false } : {}),
    },
    queryClient,
  )
  const download = useMutation(
    {
      mutationFn: ({ from, file }: { from: DriveTarget; file: StoredFile }) =>
        downloadDriveFile(teamId, from, file, browseOnly),
      onSuccess: (saved) => {
        if (saved) toast.success(t('File saved'))
      },
      onError: (error) => {
        if (browseOnly) recheckDriveBrowser(teamId, userId, error)
        toast.apiError(t('Could not download the file'), error)
      },
    },
    queryClient,
  )

  useEffect(() => {
    if (browseOnly) recheckDriveBrowser(teamId, userId, docs.error ?? files.error)
  }, [browseOnly, docs.error, files.error, teamId, userId])

  function refresh() {
    void docs.refetch()
    if (showFiles) void files.refetch()
  }
  const listing = showFiles && !files.isError ? files.data : undefined
  const rows = browse(docs.isError ? [] : (docs.data ?? []), listing, location, page)

  return {
    rows,
    refresh,
    wiki,
    canUpload: listing?.canWrite === true,
    downloading: download.isPending ? download.variables.file.id : undefined,
    onDownload: (file: StoredFile) => {
      if (target) download.mutate({ from: target, file })
    },
    loading: docs.isPending || (showFiles && files.isPending),
    failed: docs.isError || (showFiles && files.isError),
  }
}

function Filters({
  choices,
  location,
  page,
  onLocation,
  browseOnly,
}: Pick<Props, 'choices' | 'location' | 'page' | 'onLocation' | 'browseOnly'>) {
  const { target, folder, search, category } = location
  const options = scopeOptions(choices)
  const path = folder ? folder.split('/') : []
  const crumbs = [
    { label: t('All folders'), folder: '' },
    ...path.map((name, index) => ({
      label: index === 0 && target?.scope === 'bot' ? folderLabel(name) : name,
      folder: path.slice(0, index + 1).join('/'),
    })),
  ]
  const currentFolder = useRef<HTMLSpanElement>(null)
  const previousFolder = useRef(folder)

  function goTo(folder: string) {
    onLocation({ ...location, folder, search: '' })
  }

  useLayoutEffect(() => {
    if (browseOnly && folder !== previousFolder.current) currentFolder.current?.focus()
    previousFolder.current = folder
  }, [browseOnly, folder])
  const categories = [
    { value: 'active', label: t('Active') },
    { value: 'templates', label: t('Templates') },
    { value: 'archived', label: t('Archived') },
  ] as const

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
        {page !== 'team.wiki' && !browseOnly && (
          <AppSelect
            size="sm"
            className="w-36 max-w-full"
            ariaLabel={t('Status')}
            options={[...categories]}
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
        {!browseOnly && (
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
        )}
      </div>
      {(browseOnly || path.length > 0) && (
        <nav aria-label={t('Folders')} className="mt-3 flex flex-wrap items-center gap-1">
          {browseOnly && folder && (
            <Button size="xs" variant="ghost" onClick={() => goTo(path.slice(0, -1).join('/'))}>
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
                  onClick={() => goTo(crumb.folder)}
                >
                  {crumb.label}
                </Button>
              )}
            </Fragment>
          ))}
        </nav>
      )}
    </>
  )
}

export function DriveLibrary(props: Props) {
  const { page, teamId, choices, location, onLocation, onNavigate, userId, onCreated, browseOnly } =
    props
  const [source, setSource] = useState<Source | null>(null)
  const title = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    if (browseOnly) title.current?.focus()
  }, [browseOnly])
  const { rows, refresh, loading, failed, wiki, canUpload, downloading, onDownload } =
    useLibrary(props)
  const { target, folder } = location
  const bot = page === 'team.drive' && target?.scope === 'bot' ? target.ref : undefined
  const empty = !rows.folders.length && !rows.files.length && !rows.docs.length
  const teamNotice =
    props.teamOnComputer && page === 'team.documents' && (!target || target.scope === 'team')

  return (
    <div className="min-h-0 flex-1 overflow-y-auto text-[13px]">
      <div className="mx-auto max-w-5xl px-5 pb-10">
        <header className="flex flex-wrap items-center justify-between gap-3 py-5">
          {browseOnly ? (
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
          {!wiki && !browseOnly && (
            <LibraryActions
              teamId={teamId}
              userId={userId}
              bot={bot}
              canUpload={canUpload}
              folder={folder}
              target={target}
              onRefresh={refresh}
              onCreate={setSource}
            />
          )}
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
        {!loading && !failed && empty && <Empty search={location.search} wiki={wiki} />}
        {(!browseOnly || (!loading && !failed)) && (
          <LibraryRows
            rows={rows}
            location={location}
            options={scopeOptions(choices)}
            userId={userId}
            wiki={wiki}
            onFolder={(name) =>
              onLocation({ ...location, folder: folder ? `${folder}/${name}` : name, search: '' })
            }
            onOpen={(id) => onNavigate(page, id)}
            onTemplate={browseOnly ? undefined : (entry) => setSource({ kind: 'template', entry })}
            downloading={downloading}
            onDownload={onDownload}
          />
        )}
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
