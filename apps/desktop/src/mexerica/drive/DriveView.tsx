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
import { driveChoices, readDocument, readPublication } from './client'
import { DriveLink } from './DriveLink'
import { parseDriveLink } from './links'
import { DriveLibrary } from './DriveLibrary'
import { PlaceLine } from './DrivePlace'
import { noteTeamPlace, useTeamPlace } from './teamPlace'
import { Editor } from './Editor'
import { start } from './library'
import { placeErrorOf, teamOnOwnComputer } from './place'
import { useDriveAvailability, useDriveOwnPlace } from './useDriveEnabled'
import { WikiWithdrawal } from './WikiWithdrawal'

import type { DriveDoc, DriveTarget } from './contract'
import type { DrivePage } from '../../lib/teamOverviewNav'

type Props = {
  teamId: string
  userId: string
  page: DrivePage
  documentId: string
  link?: string
  linkedTarget?: DriveTarget
  /** The team folder a shortcut opens. */
  folder?: string
  /** Opened from the main rail, which follows the person's access to this team. */
  rail?: boolean
  onNavigate: (key: DrivePage, id?: string) => void
  onOpenConversation: (id: string) => void
}

const emptyChoices = { bots: [], groups: [], users: [] }

export function DriveView(props: Props) {
  const check = useDriveAvailability(!props.rail)
  const browser = useDriveBrowser(props.teamId, props.userId, props.rail === true)
  const loading = props.rail ? browser.loading : check.isPending
  // A check with no answer keeps the list and a half-filled form; an open document closes.
  const kept = check.data === true && !(check.isError && props.documentId)
  const available = props.rail ? browser.available : kept
  const retry = props.rail ? browser.refetch : check.refetch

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
        {props.rail && browser.denied ? t('Access removed') : t('Drive is unavailable.')}
        <Button size="sm" onClick={() => void retry()}>
          {t('Retry')}
        </Button>
      </div>
    )

  const intent = props.link === undefined ? undefined : parseDriveLink(props.link, props.userId)

  if (intent === null || intent?.fileId)
    return (
      <DriveLink
        teamId={props.teamId}
        userId={props.userId}
        link={intent}
        onClose={() => props.onNavigate('team.drive')}
      />
    )

  return (
    <DrivePageView
      key={JSON.stringify([props.teamId, props.userId, props.page, props.rail, props.link])}
      {...props}
      {...(intent && { folder: intent.folder, linkedTarget: intent.target })}
    />
  )
}

function DrivePageView({
  teamId,
  userId,
  page,
  documentId,
  linkedTarget,
  folder,
  rail,
  onNavigate,
  onOpenConversation,
}: Props) {
  const wiki = page === 'team.wiki'
  const [location, setLocation] = useState(() => ({
    ...start(page, folder),
    ...(linkedTarget && { target: linkedTarget }),
  }))
  const [opened, setOpened] = useState(folder)
  // The document whose sharing was asked for from its row.
  const [sharing, setSharing] = useState('')

  if (folder !== opened) {
    setOpened(folder)
    if (folder) setLocation(start(page, folder))
  }
  const key = [...queryKeys.team(teamId), 'drive', userId] as const
  const choices = useQuery(
    { queryKey: queryKeys.driveChoices(teamId, userId), queryFn: () => driveChoices(teamId) },
    queryClient,
  )
  const doc = useQuery(
    {
      queryKey: [...key, 'document', wiki, documentId],
      queryFn: ({ queryKey }) =>
        wiki
          ? readPublication(teamId, documentId, queryClient.getQueryData<DriveDoc>(queryKey))
          : readDocument(teamId, documentId),
      refetchInterval: (query) =>
        wiki || query.state.data?.scope === 'team' ? DRIVE_RECHECK_MS : false,
      enabled: Boolean(documentId),
      gcTime: 0,
      retry: false,
    },
    queryClient,
  )
  const item = DRIVE_NAV_ITEMS.find((nav) => nav.key === page)!
  const close = () => {
    setSharing('')
    onNavigate(page)
  }

  useEffect(() => {
    if (rail) recheckDriveBrowser(teamId, userId, doc.error)
  }, [rail, doc.error, teamId, userId])
  const ownPlace = useDriveOwnPlace()
  const teamOnComputer = useTeamPlace(teamId, userId)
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
    const options = choices.data ?? emptyChoices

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
          onShare={(id) => {
            setSharing(id)
            onNavigate(page, id)
          }}
          teamOnComputer={ownPlace && teamOnComputer === true}
          rail={rail}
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
          sharing={sharing === documentId}
        />
      </>
    )
  }

  return (
    <PageMeta
      pageKey={page}
      title={doc.isError ? item.label : (doc.data?.title ?? item.label)}
      icon={<item.icon className="size-3.5 text-tertiary" />}
    >
      <div className="flex h-full min-h-0 flex-col text-main">
        {choices.isError && (
          <p role="alert" className="px-5 py-2 text-sm text-warning">
            {t('Could not load people, channels and Bots.')}{' '}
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
