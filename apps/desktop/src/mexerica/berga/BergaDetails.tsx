import { FolderOpen, Lock, Monitor, X } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { api } from '../../api'
import { openSessionDesktop } from '../../app/workspace/openSessionDesktop'
import { usePaneId } from '../../app/workspace/WorkspacePaneContext'
import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { sessionDesktopsOf } from '../../components/agent/panel/shells'
import { SummaryRow, sectionClass } from '../../components/agent/summary/ChatSummaryRows'
import { SummarySection } from '../../components/agent/summary/SummarySection'
import { BotRuntimeSection } from '../../components/channels/BotRuntimeSection'
import { useBotRuntimeControl } from '../../components/channels/useBotRuntimeControl'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { runtimeStateOf, subscribeRuntimeStates } from '../../lib/agentRuntimeStates'
import { setChatSummaryOpen } from '../../lib/chatSummaryPanel'
import { useOpenedConversation } from '../../lib/openedConversation'
import { BotToolsSection } from '../bot-tools/BotToolsSection'
import { botToolsText } from '../bot-tools/texts'
import { useBotToolsOffer } from '../bot-tools/use-bot-tools'
import { showDesktopOpenError } from '../desktop-permission-toast'
import { BotFilesSection } from '../files/BotFiles'
import { useStorageCapabilities } from '../files/use-bot-files'
import { MexeriquinhaImage } from '../MexeriquinhaImage'
import { PrivateConversationSection } from '../private-room/PrivateConversation'
import { usePrivateCapabilities } from '../private-room/use-private-room'
import { SwitchRow } from '../whatsapp/WhatsappTranscription'

import { DirectorEntry } from './director/DirectorEntry'
import { BERGA_NAME } from './name'
import { useBergaBotSections } from './queries'

import type { UserInfo } from '../../types'
import type { AgentProvider } from '../../types/runtime'
import type { ReactNode } from 'react'

const OFF = 'disabled:opacity-50 data-[disabled]:opacity-50'

/** A row BERGA does not use: shown dimmed, opening nothing. */
function Off({ children }: { children: ReactNode }) {
  return (
    <div aria-disabled="true" className="opacity-50">
      {children}
    </div>
  )
}

/** Why a section is off for BERGA, under what it would show. */
function Why({ children }: { children: ReactNode }) {
  return <p className="px-1 pt-1 text-xs leading-5 text-tertiary">{children}</p>
}

/**
 * BERGA's details beside its chat, as a Bot's are: its card, Runtime, Files, Bot tools and
 * Private conversation. Where the server lets BERGA use them, they work as a Bot's; an older
 * server keeps them off, with the reason. Each appears where the server offers it to Bots.
 */
export function BergaDetails({
  teamId,
  sessionId,
  user,
  onOpenSession,
}: {
  teamId: string
  sessionId: string
  user: UserInfo
  onOpenSession?: (sessionId: string) => void
}) {
  const paneId = usePaneId()
  const opened = useOpenedConversation(sessionId)
  const runtime = useBotRuntimeControl(teamId, sessionId, true, user, () => {})
  const sections = useBergaBotSections(teamId)

  return (
    <>
      <section
        aria-label={BERGA_NAME}
        className={`${sectionClass} relative flex flex-col items-center pt-5 text-center`}
      >
        <div className="absolute top-2 right-2 flex items-center gap-0.5">
          <IconButton
            label={t('Close')}
            shortcut="mod+i"
            icon={<X />}
            onClick={() => setChatSummaryOpen(paneId, false)}
          />
        </div>
        <MexeriquinhaImage art="berga" state="livre" size={56} className="size-14 object-contain" />
        <p className="mt-2.5 max-w-full truncate px-16 text-[15px] font-semibold text-main">
          {BERGA_NAME}
        </p>
        {onOpenSession && (
          <DirectorEntry teamId={teamId} className="mt-2" onOpenSession={onOpenSession} />
        )}
        {sections ? (
          <BergaCardActions
            {...{ teamId, sessionId, onOpenSession }}
            provider={opened?.agentRuntime}
          />
        ) : (
          <>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Button variant="secondary" size="sm" disabled className={OFF}>
                <AgentProviderIcon provider={opened?.agentRuntime} className="size-3.5" />
                {t('Task')}
              </Button>
              <Button variant="secondary" size="sm" disabled className={OFF}>
                <Monitor className="size-3.5" />
                {t('Desktop')}
              </Button>
            </div>
            <Why>
              {t('Berga only coordinates: this chat is its task, and it never uses a computer.')}
            </Why>
          </>
        )}
      </section>
      <BotRuntimeSection
        teamId={teamId}
        bot={sessionId}
        runtime={runtime}
        listed={opened}
        owned
        readable
      />
      {sections ? (
        <>
          <BotFilesSection teamId={teamId} bot={sessionId} owned />
          <BotToolsSection teamId={teamId} bot={sessionId} owned />
          <PrivateConversationSection botSessionId={sessionId} botRuntimeId={opened?.runtimeId} />
        </>
      ) : (
        <BergaSectionsOff />
      )}
    </>
  )
}

/** An older server keeps BERGA out of a Bot's Files, tools and rooms: shown off, with why. */
function BergaSectionsOff() {
  const storage = useStorageCapabilities()
  const tools = useBotToolsOffer(true)
  const rooms = usePrivateCapabilities()

  return (
    <>
      {storage.botStorage && (
        <SummarySection title={t('Files')}>
          <Off>
            <SummaryRow
              icon={<FolderOpen className="size-3.5" strokeWidth={1.8} />}
              label={t('Files')}
            />
          </Off>
          <Why>{t('Berga keeps no files: the bots it hands work to keep theirs.')}</Why>
        </SummarySection>
      )}
      {tools && (
        <SummarySection title={botToolsText.title()}>
          <Off>
            <SwitchRow
              label={botToolsText.transcription()}
              checked={false}
              disabled
              onChange={() => {}}
            />
          </Off>
          <Why>{t('Berga runs no tools: the bots it hands work to use theirs.')}</Why>
        </SummarySection>
      )}
      {rooms.privateRooms && (
        <SummarySection title={t('Private conversation')}>
          <Off>
            <SummaryRow
              icon={<Lock className="size-3.5" strokeWidth={1.8} />}
              label={t('New private conversation')}
            />
          </Off>
          <Why>{t('This chat with Berga is already yours alone.')}</Why>
        </SummarySection>
      )}
    </>
  )
}

/** BERGA's Task and Desktop, as a Bot's: its own task, and its computer's screen when it has one. */
function BergaCardActions({
  teamId,
  sessionId,
  provider,
  onOpenSession,
}: {
  teamId: string
  sessionId: string
  provider: AgentProvider | undefined
  onOpenSession?: (sessionId: string) => void
}) {
  const state = useSyncExternalStore(
    subscribeRuntimeStates,
    () => runtimeStateOf(sessionId),
    () => undefined,
  )
  const desktop = sessionDesktopsOf(teamId, { runtimeState: state }).canOpen

  if (!onOpenSession && !desktop) return null

  return (
    <div className="mt-3 flex flex-wrap justify-center gap-2">
      {onOpenSession && (
        <Button
          variant="secondary"
          size="sm"
          title={t('Open session')}
          onClick={() => onOpenSession(sessionId)}
        >
          <AgentProviderIcon provider={provider} className="size-3.5" />
          {t('Task')}
        </Button>
      )}
      {desktop && (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            void openSessionDesktop(teamId, sessionId, api.openSessionDesktop).catch(
              showDesktopOpenError,
            )
          }}
        >
          <Monitor className="size-3.5" />
          {t('Desktop')}
        </Button>
      )}
    </div>
  )
}
