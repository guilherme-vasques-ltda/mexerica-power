// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { PageMeta } from '../../app/pageMeta'
import { openBotChannel } from '../../components/channels/botChannel'
import { seedChannelComposer } from '../../components/channels/channelSeed'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { DRIVE_NAV_ITEMS } from '../../lib/teamOverviewNav'

import { AccessRecovery } from './AccessRecovery'
import { DRIVE_RECHECK_MS, recheckDriveBrowser, useDriveBrowser } from './browser'
import { BrowserDocumentPreview } from './BrowserDocumentPreview'
import { driveChoices, readDocument } from './client'
import { DriveLibrary } from './DriveLibrary'
import { PlaceLine } from './DrivePlace'
import { Editor } from './Editor'
import { start } from './library'
import { placeErrorOf, teamOnOwnComputer } from './place'
import { useDriveAvailability, useDriveOwnPlace } from './useDriveEnabled'
import { WikiWithdrawal } from './WikiWithdrawal'

import type { DriveDoc } from './contract'
import type { DrivePage } from '../../lib/teamOverviewNav'

type Props = {
  teamId: string
  userId: string
  page: DrivePage
  documentId: string
  /** The team folder a shortcut opens. */
  folder?: string
  browseOnly?: boolean
  onNavigate: (key: DrivePage, id?: string) => void
  onOpenConversation: (id: string) => void
}

const emptyChoices = { bots: [], groups: [], users: [] }

// The list has no place of its own: the last team document seen says where the team's are.
const teamPlaceKey = (teamId: string, userId: string) => [
  ...queryKeys.team(teamId),
  'drive',
  userId,
  'team-on-own-computer',
]

function noteTeamPlace(teamId: string, userId: string, mine: boolean | undefined) {
  if (mine !== undefined) queryClient.setQueryData(teamPlaceKey(teamId, userId), mine)
}

export function DriveView(props: Props) {
  const check = useDriveAvailability(!props.browseOnly)
  const browser = useDriveBrowser(props.teamId, props.userId, props.browseOnly === true)
  const loading = props.browseOnly ? browser.loading : check.isPending
  const available = props.browseOnly ? browser.available : !check.isError && check.data
  const retry = props.browseOnly ? browser.refetch : check.refetch

  if (loading)
    return (
      <p role="status" className="p-6 text-sm text-secondary">
        {t('Loading…')}
      </p>
    )
  if (!available)
    return (
      <div
        role="alert"
        className="flex items-center justify-center gap-3 p-6 text-sm text-secondary"
      >
        {props.browseOnly && browser.denied ? t('Access removed') : t('Drive is unavailable.')}
        <Button size="sm" onClick={() => void retry()}>
          {t('Retry')}
        </Button>
      </div>
    )

  return (
    <DrivePageView
      key={JSON.stringify([props.teamId, props.userId, props.page, props.browseOnly])}
      {...props}
    />
  )
}

function DrivePageView({
  teamId,
  userId,
  page,
  documentId,
  folder,
  browseOnly,
  onNavigate,
  onOpenConversation,
}: Props) {
  const wiki = page === 'team.wiki'
  const [location, setLocation] = useState(() => start(page, folder))
  const [opened, setOpened] = useState(folder)

  if (folder !== opened) {
    setOpened(folder)
    if (folder) setLocation(start(page, folder))
  }
  const key = [...queryKeys.team(teamId), 'drive', userId] as const
  const choices = useQuery(
    { queryKey: [...key, 'choices'], queryFn: () => driveChoices(teamId), enabled: !browseOnly },
    queryClient,
  )
  const doc = useQuery(
    {
      queryKey: browseOnly
        ? [...key, 'browser-document', documentId]
        : [...key, 'document', wiki, documentId],
      queryFn: () => readDocument(teamId, documentId, wiki ? 'wiki' : undefined),
      enabled: Boolean(documentId),
      gcTime: 0,
      retry: false,
      refetchInterval: browseOnly ? DRIVE_RECHECK_MS : false,
    },
    queryClient,
  )
  const item = DRIVE_NAV_ITEMS.find((nav) => nav.key === page)!
  const close = () => onNavigate(page)

  useEffect(() => {
    if (browseOnly) recheckDriveBrowser(teamId, userId, doc.error)
  }, [browseOnly, doc.error, teamId, userId])
  const ownPlace = useDriveOwnPlace(!browseOnly)
  const teamOnComputer = useQuery(
    {
      queryKey: teamPlaceKey(teamId, userId),
      queryFn: () => false,
      staleTime: Infinity,
      gcTime: Infinity,
      enabled: !browseOnly,
    },
    queryClient,
  ).data
  const seenTeamPlace = teamOnOwnComputer(doc.data)

  useEffect(() => noteTeamPlace(teamId, userId, seenTeamPlace), [teamId, userId, seenTeamPlace])

  // Opening a Bot can create its first chat. Ignore late replies after leaving the document.
  const pendingAsk = useRef(0)

  useLayoutEffect(
    () => () => {
      pendingAsk.current++
    },
    [documentId],
  )

  function ask(botId: string, prompt: string) {
    if (!choices.data?.bots.some((bot) => bot.id === botId)) return
    const request = ++pendingAsk.current

    openBotChannel(teamId, botId, (channel) => {
      if (pendingAsk.current !== request) return
      const chatId = channel.replace(/^agent-session:/u, '')

      seedChannelComposer(chatId, prompt, { append: true })
      setSidebarMode(teamId, 0)
      onOpenConversation(chatId)
    })
  }

  function changed(next: DriveDoc) {
    noteTeamPlace(teamId, userId, teamOnOwnComputer(next))
    void queryClient.invalidateQueries({ queryKey: [...key, 'list'] })
    if (next.id !== documentId) {
      const { scope, ref, folder } = next
      const target = scope === 'bot' || scope === 'group' ? { scope, ref } : { scope }

      setLocation({ ...start(page), target, folder })
      onNavigate(wiki ? 'team.documents' : page, next.id)

      return
    }
    if (!wiki) {
      queryClient.setQueryData([...key, 'document', false, documentId], next)
      void queryClient.invalidateQueries({ queryKey: [...key, 'document', true, documentId] })
    }
  }

  function content() {
    if (browseOnly && documentId)
      return (
        <BrowserDocumentPreview
          teamId={teamId}
          doc={doc.data}
          error={doc.error}
          loading={doc.isPending}
          onClose={close}
          onRetry={() => void doc.refetch()}
        />
      )
    if (documentId && doc.isError)
      return (
        <div role="alert" className="flex flex-col items-center gap-3 p-8 text-sm text-secondary">
          {t('Could not open this document.')}
          {placeErrorOf(doc.error) && <p>{placeErrorOf(doc.error)}</p>}
          <AccessRecovery
            key={documentId}
            teamId={teamId}
            id={documentId}
            wiki={wiki}
            choices={choices.data}
            onDone={() => {
              void queryClient.invalidateQueries({ queryKey: [...key, 'list'] })
              close()
            }}
          />
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={close}>
              {t('Back')}
            </Button>
            <Button size="sm" onClick={() => void doc.refetch()}>
              {t('Retry')}
            </Button>
          </div>
        </div>
      )
    const options = browseOnly ? emptyChoices : (choices.data ?? emptyChoices)

    if (!documentId)
      return (
        <DriveLibrary
          page={page}
          userId={userId}
          teamId={teamId}
          choices={options}
          location={location}
          onLocation={setLocation}
          onNavigate={onNavigate}
          onCreated={changed}
          teamOnComputer={ownPlace && teamOnComputer === true}
          browseOnly={browseOnly}
        />
      )
    if (!doc.data) return <p className="p-6 text-sm text-secondary">{t('Loading…')}</p>

    return (
      <>
        {ownPlace && !wiki && <PlaceLine doc={doc.data} />}
        {wiki && doc.data.withdrawKey && (
          <WikiWithdrawal
            key={JSON.stringify([documentId, doc.data.withdrawKey])}
            teamId={teamId}
            id={documentId}
            withdrawKey={doc.data.withdrawKey}
            onWithdrawn={() => {
              void queryClient.invalidateQueries({ queryKey: [...key, 'list', true] })
              close()
            }}
          />
        )}
        <Editor
          key={documentId}
          teamId={teamId}
          doc={doc.data}
          wiki={wiki}
          choices={options}
          onChange={changed}
          onClose={close}
          onAsk={ask}
        />
      </>
    )
  }

  return (
    <PageMeta
      pageKey={page}
      title={browseOnly || doc.isError ? item.label : (doc.data?.title ?? item.label)}
      icon={<item.icon className="size-3.5 text-tertiary" />}
    >
      <div className="flex h-full min-h-0 flex-col text-main">
        {!browseOnly && choices.isError && (
          <p role="alert" className="px-5 py-2 text-sm text-warning">
            {t('Could not load people, groups and Bots.')}{' '}
            <Button size="xs" variant="ghost" onClick={() => void choices.refetch()}>
              {t('Retry')}
            </Button>
          </p>
        )}
        {content()}
      </div>
    </PageMeta>
  )
}
