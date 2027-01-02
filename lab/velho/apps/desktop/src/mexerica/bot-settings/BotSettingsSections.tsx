// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Collapsible } from '@base-ui/react/collapsible'
import { ChevronDown, Settings2 } from 'lucide-react'

import { BotGuestChatsSection } from '../../components/channels/BotGuestChatsSection'
import { BotRuntimeSection } from '../../components/channels/BotRuntimeSection'
import { t } from '../../i18n'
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

/** In the profile, only Start conversations has its own fold. */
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

  const fold = tab || place === 'automations'

  return <SectionFold value={fold ? (open ? 'open' : 'closed') : null}>{children}</SectionFold>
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
  onOpenAutomations,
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
  /** Inside the editor: shows its Automations tab. */
  onOpenAutomations?: () => void
}) {
  const planStatus = useStatusRules(teamId, bot, owned)
  const advanced = (
    <>
      <In place="connections" tab={tab}>
        <BotWhatsappSection teamId={teamId} bot={bot} owned={owned} onShowChat={onShowChat} />
      </In>
      <In place="tools" tab={tab}>
        <BotVoiceSection teamId={teamId} bot={bot} owned={owned} />
        <BotAudioToolsSection teamId={teamId} bot={bot} owned={owned} />
        <BotVoiceCostSection bot={bot} owned={owned} />
        <BotResearchSection bot={bot} owned={owned} />
        <BotImagesSection teamId={teamId} bot={bot} owned={owned} />
      </In>
      <In place="tools" tab={tab} open>
        <BotToolsSection teamId={teamId} bot={bot} owned={owned} planStatus={planStatus} />
      </In>
      <In place="general" tab={tab}>
        <ReservedSection teamId={teamId} bot={bot} owned={owned} />
      </In>
      <In place="connections" tab={tab}>
        <BotPackageSection
          teamId={teamId}
          bot={bot}
          owned={owned}
          onOpenAutomations={onOpenAutomations}
        />
        <BotPacksSection
          teamId={teamId}
          bot={bot}
          owned={owned}
          view={tab && botSkillsAndCopy.read() ? 'connections' : 'all'}
        />
      </In>
    </>
  )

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
      {tab || !owned ? (
        advanced
      ) : (
        <Collapsible.Root className="has-[.bot-advanced:empty]:hidden">
          <Collapsible.Trigger className="group flex w-full items-center gap-2 rounded-lg px-4 py-3 text-start text-[13px] font-semibold text-main hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus">
            <Settings2 aria-hidden className="size-4 text-secondary" />
            {t('Advanced settings')}
            <ChevronDown
              aria-hidden
              className="ms-auto size-4 group-data-[panel-open]:rotate-180"
            />
          </Collapsible.Trigger>
          <Collapsible.Panel keepMounted>
            <div className="bot-advanced flex flex-col gap-3">{advanced}</div>
          </Collapsible.Panel>
        </Collapsible.Root>
      )}
    </>
  )
}
