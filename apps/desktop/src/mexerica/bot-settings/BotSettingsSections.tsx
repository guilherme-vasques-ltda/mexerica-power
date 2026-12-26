import { BotGuestChatsSection } from '../../components/channels/BotGuestChatsSection'
import { BotRuntimeSection } from '../../components/channels/BotRuntimeSection'
import { BotInitiativeSection } from '../bot-initiative/BotInitiativeSection'
import { BotPackageSection } from '../bot-packages/BotPackageSection'
import { BotPacksSection } from '../bot-packs/BotPacksSection'
import { BotToolsSection } from '../bot-tools/BotToolsSection'
import { BotFilesSection } from '../files/BotFiles'
import { BotImagesSection } from '../images/BotImagesSection'
import { useStatusRules } from '../plan-status-approval/use-status-rules'
import { BotResearchSection } from '../research/BotResearchSection'
import { ReservedSection } from '../reserved-bots/ReservedSection'
import { BotAudioToolsSection } from '../voice/BotAudioToolsSection'
import { BotVoiceCostSection } from '../voice/BotVoiceCostSection'
import { BotVoiceSection } from '../voice/BotVoiceSection'
import { BotWhatsappSection } from '../whatsapp/WhatsappSection'

import { botSkillsAndCopy } from './editorOptions'
import { SectionFold } from './section-fold'

import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { BotTab } from './route'
import type { ComponentProps, ReactNode } from 'react'

/** One section in its editor tab, folded there; without a tab, every section as it is. */
function In({
  place,
  tab,
  open = false,
  children,
}: {
  place: BotTab
  tab: BotTab | undefined
  open?: boolean
  children: ReactNode
}) {
  if (tab && place !== tab) return null

  return <SectionFold value={tab ? (open ? 'open' : 'closed') : null}>{children}</SectionFold>
}

/** A Bot's settings that apply at once: all of them in its chat's details, one tab's in its editor. */
export function BotSettingsSections({
  teamId,
  bot,
  owned,
  readable,
  runtime,
  listed,
  tab,
  onShowChat,
}: {
  teamId: string
  bot: string
  owned: boolean
  readable: boolean
  runtime: RuntimeControl | undefined
  listed: (ComponentProps<typeof BotRuntimeSection>['listed'] & { runtimeId?: string }) | undefined
  /** The editor tab to show; absent, every section shows. */
  tab?: BotTab
  /** Brings the Bot's chat to view, for what opens beside it. */
  onShowChat?: () => void
}) {
  const planStatus = useStatusRules(teamId, bot, owned)

  return (
    <>
      <In place="general" tab={tab}>
        <BotGuestChatsSection teamId={teamId} bot={bot} owned={owned} />
      </In>
      <In place="general" tab={tab} open>
        <BotRuntimeSection
          teamId={teamId}
          bot={bot}
          runtime={runtime}
          listed={listed}
          owned={owned}
          readable={readable}
        />
      </In>
      <In place="automations" tab={tab}>
        <BotInitiativeSection bot={bot} owned={owned} />
      </In>
      <In place="tools" tab={tab}>
        <BotFilesSection teamId={teamId} bot={bot} owned={owned} />
      </In>
      <In place="connections" tab={tab}>
        <BotWhatsappSection teamId={teamId} bot={bot} owned={owned} onShowChat={onShowChat} />
      </In>
      <In place="tools" tab={tab}>
        <BotVoiceSection teamId={teamId} bot={bot} owned={owned} />
        <BotAudioToolsSection teamId={teamId} bot={bot} owned={owned} />
        <BotVoiceCostSection bot={bot} owned={owned} />
        <BotResearchSection bot={bot} owned={owned} />
        <BotImagesSection bot={bot} owned={owned} />
      </In>
      <In place="tools" tab={tab} open>
        <BotToolsSection teamId={teamId} bot={bot} owned={owned} planStatus={planStatus} />
      </In>
      <In place="general" tab={tab}>
        <ReservedSection teamId={teamId} bot={bot} owned={owned} />
      </In>
      <In place="connections" tab={tab}>
        <BotPackageSection teamId={teamId} bot={bot} owned={owned} />
        <BotPacksSection
          teamId={teamId}
          bot={bot}
          owned={owned}
          view={tab && botSkillsAndCopy.read() ? 'connections' : 'all'}
        />
      </In>
    </>
  )
}
