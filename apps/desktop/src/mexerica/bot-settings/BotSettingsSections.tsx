import { BotGuestChatsSection } from '../../components/channels/BotGuestChatsSection'
import { BotRuntimeSection } from '../../components/channels/BotRuntimeSection'
import { BotInitiativeSection } from '../bot-initiative/BotInitiativeSection'
import { BotPackageSection } from '../bot-packages/BotPackageSection'
import { BotPacksSection } from '../bot-packs/BotPacksSection'
import { BotToolsSection } from '../bot-tools/BotToolsSection'
import { BotFilesSection } from '../files/BotFiles'
import { BotImagesSection } from '../images/BotImagesSection'
import { ReservedSection } from '../reserved-bots/ReservedSection'
import { useStatusRules } from '../plan-status-approval/use-status-rules'
import { BotResearchSection } from '../research/BotResearchSection'
import { BotAudioToolsSection } from '../voice/BotAudioToolsSection'
import { BotVoiceCostSection } from '../voice/BotVoiceCostSection'
import { BotVoiceSection } from '../voice/BotVoiceSection'
import { BotWhatsappSection } from '../whatsapp/WhatsappSection'

import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { ComponentProps } from 'react'

/** A Bot's settings under its card: the same in its chat's details and in Settings → Bots. */
export function BotSettingsSections({
  teamId,
  bot,
  owned,
  readable,
  runtime,
  listed,
}: {
  teamId: string
  bot: string
  owned: boolean
  readable: boolean
  runtime: RuntimeControl | undefined
  listed: (ComponentProps<typeof BotRuntimeSection>['listed'] & { runtimeId?: string }) | undefined
}) {
  const planStatus = useStatusRules(teamId, bot, owned)

  return (
    <>
      <BotGuestChatsSection teamId={teamId} bot={bot} owned={owned} />
      <BotRuntimeSection
        teamId={teamId}
        bot={bot}
        runtime={runtime}
        listed={listed}
        owned={owned}
        readable={readable}
      />
      <BotInitiativeSection bot={bot} owned={owned} />
      <BotFilesSection teamId={teamId} bot={bot} owned={owned} />
      <BotWhatsappSection teamId={teamId} bot={bot} owned={owned} />
      <BotVoiceSection teamId={teamId} bot={bot} owned={owned} />
      <BotAudioToolsSection teamId={teamId} bot={bot} owned={owned} />
      <BotVoiceCostSection bot={bot} owned={owned} />
      <BotResearchSection bot={bot} owned={owned} />
      <BotImagesSection bot={bot} owned={owned} />
      <BotToolsSection teamId={teamId} bot={bot} owned={owned} planStatus={planStatus} />
      <ReservedSection teamId={teamId} bot={bot} owned={owned} />
      <BotPackageSection teamId={teamId} bot={bot} owned={owned} />
      <BotPacksSection teamId={teamId} bot={bot} owned={owned} />
    </>
  )
}
