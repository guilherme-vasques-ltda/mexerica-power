import { t } from '../../i18n'
import { SubHeader } from '../../views/settings/shared'
import { AppIconPicker } from '../AppIconPicker'
import { BergaScreenSetting } from '../berga/screen/ScreenSetting'
import { ChatSettingsShortcut } from '../chat-ui/ChatSettingsShortcut'
import { DetectCodePreference } from '../code-detect/DetectCodePreference'
import { ConclusionImagePreference } from '../conclusion-image/ConclusionImagePreference'
import { ModelDetailsPreference } from '../model-catalog/ModelDetailsPreference'
import { NextPromptPreference } from '../next-prompt/NextPromptPreference'
import { ReplySuggestionsPreference } from '../next-prompt/ReplySuggestionsPreference'
import { PhrasePreference } from '../phrase-complete/PhrasePreference'
import { ReturnReminderPreference } from '../return-reminder/ReturnReminderPreference'
import { SpecialistPilotSetting } from '../specialist-choice/SpecialistPilotSetting'
import { TurnChangesPreference } from '../turn-changes/TurnChangesPreference'
import { ReviewPreference } from '../video-review/ReviewPreference'

import { ActivityDetailPreference } from './ActivityDetailPreference'
import { BotFixPreference } from './BotFixPreference'
import { ComposerSendKeyPreference } from './ComposerSendKeyPreference'
import { ContentMinimapPreference } from './ContentMinimapPreference'
import { ConversationLifecyclePreference } from './ConversationLifecyclePreference'
import { LiveReplyPreference } from './LiveReplyPreference'
import { MentionModelsPreference } from './MentionModelsPreference'
import { MobileSimulatorPreference } from './MobileSimulatorPreference'
import { ModelPresetPreference } from './ModelPresetPreference'
import { PromptLinkPreference } from './PromptLinkPreference'
import { QuietWakesPreference } from './QuietWakesPreference'
import { SidebarCountersPreference } from './SidebarCountersPreference'
import { WaitingTipsPreference } from './WaitingTipsPreference'
import { WhereYouLeftOffPreference } from './WhereYouLeftOffPreference'

/** The rest of Appearance, by where each choice shows up in the app. */
export function AppearanceOptions({
  teamId,
  teamName,
  userId,
  onSelect,
}: {
  teamId: string | undefined
  teamName?: string
  userId: string
  onSelect: (section: string) => void
}) {
  return (
    <div className="mt-10 space-y-10">
      <section>
        <SubHeader title={t('Writing a message')} />
        <ComposerSendKeyPreference />
        <NextPromptPreference />
        <ReplySuggestionsPreference teamId={teamId} teamName={teamName} />
        <PhrasePreference />
        <MentionModelsPreference />
        {teamId && <SpecialistPilotSetting teamId={teamId} userId={userId} />}
        {teamId && <BergaScreenSetting teamId={teamId} userId={userId} />}
        <PromptLinkPreference />
      </section>
      <section>
        <SubHeader title={t('Conversations')} />
        <ActivityDetailPreference />
        <LiveReplyPreference />
        <QuietWakesPreference />
        <TurnChangesPreference />
        <ModelDetailsPreference />
        <ModelPresetPreference />
        <ContentMinimapPreference />
        <DetectCodePreference />
        <WaitingTipsPreference />
        <ConclusionImagePreference />
        <BotFixPreference />
        <ReviewPreference />
        <ConversationLifecyclePreference />
        <ChatSettingsShortcut teamId={teamId} onSelect={onSelect} />
      </section>
      <section>
        <SubHeader title={t('Sidebar and app')} />
        <SidebarCountersPreference />
        <WhereYouLeftOffPreference />
        <ReturnReminderPreference />
        <MobileSimulatorPreference />
        <AppIconPicker />
      </section>
    </div>
  )
}
