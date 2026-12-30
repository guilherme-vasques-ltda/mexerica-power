// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { AgentCredentialsCard } from '../../mexerica/agent-credentials/AgentCredentialsCard'
import { BotReactionsSection } from '../../mexerica/reactions/BotReactionsSection'
import { ChatSettingsShortcut } from '../../mexerica/chat-ui/ChatSettingsShortcut'
import { ConnectAiSection } from '../../mexerica/connect-ai/ConnectAiSection'
import { MoveFilesPreference } from '../../mexerica/conversation-move/MoveFilesPreference'
import { OutsideCheckSection } from '../../mexerica/outside-check/OutsideCheckSection'
import { ImageSettingsSection } from '../../mexerica/images/ImageSettingsSection'
import { ResearchSettingsSection } from '../../mexerica/research/ResearchSettingsSection'
import { SecuritySection } from '../../mexerica/security/SecuritySection'
import { DeviceAppsPage } from '../../mexerica/device-apps/DeviceAppsPage'
import { SpecialistPilotSetting } from '../../mexerica/specialist-choice/SpecialistPilotSetting'
import { VoiceSettingsSection } from '../../mexerica/voice/VoiceSettingsSection'

import { GeneralSection } from './GeneralSection'
import { LocalExecSection } from './LocalExecSection'
import { LocalSetupSection } from './LocalSetupSection'
import { AppearanceSection } from './personalSections'
import { NativeControlSection } from './NativeControlSection'
import { PrivacySection } from './PrivacySection'
import { ProfileSection } from './ProfileSection'
import { SignedInDevicesSection } from './SignedInDevicesSection'
import { UpdatesSection } from './UpdatesSection'
import { VaultSection } from './VaultSection'
import { WebhooksSection } from './WebhooksSection'

import type { AtlasTeam, UserInfo } from '../../types'
import type { ReactNode } from 'react'

type SectionProps = {
  anchor?: string
  onSelect: (section: string) => void
  team: AtlasTeam | undefined
  user: UserInfo
  onUserUpdated: (user: UserInfo) => void
  onTeamUpdated: (team: AtlasTeam) => void
  onTeamRemoved: (teamId: string) => void
  onSignOut: () => void
  onOpenConversation?: (sessionId: string) => void
  onOpenBotsFromVoice?: () => void
  voiceCardRef?: (card: HTMLButtonElement | null) => void
}

const SECTIONS: Partial<Record<string, (props: SectionProps) => ReactNode>> = {
  'workspace.general': ({ anchor, team, user, onTeamUpdated, onTeamRemoved }) => (
    <GeneralSection
      anchor={anchor}
      team={team}
      userEmail={user.email}
      onTeamUpdated={onTeamUpdated}
      onTeamRemoved={onTeamRemoved}
    />
  ),
  'workspace.webhooks': ({ team }) => <WebhooksSection team={team} />,
  'preferences.localSetup': ({ team }) => <LocalSetupSection team={team} />,
  'preferences.botReactions': ({ user }) => <BotReactionsSection userId={user.id} />,
  'account.profile': ({ user, onSignOut, onUserUpdated }) => (
    <ProfileSection user={user} onSignOut={onSignOut} onUserUpdated={onUserUpdated} />
  ),
  'account.devices': ({ onSignOut }) => <SignedInDevicesSection onSignOut={onSignOut} />,
  'account.authentication': ({ user, onSignOut }) => (
    <SecuritySection email={user.email} onSignOut={onSignOut} />
  ),
  'account.vault': ({ user }) => <VaultSection userId={user.id} />,
  'account.voice': ({ user, team, onOpenBotsFromVoice, voiceCardRef }) => (
    <VoiceSettingsSection
      userId={user.id}
      teamId={team?.id}
      onOpenBots={onOpenBotsFromVoice}
      botCardRef={voiceCardRef}
    />
  ),
  'account.outsideCheck': ({ user }) => <OutsideCheckSection userId={user.id} />,
  'account.research': ({ user, team }) => (
    <ResearchSettingsSection userId={user.id} teamId={team?.id} />
  ),
  'account.images': ({ user, team }) => <ImageSettingsSection userId={user.id} teamId={team?.id} />,
  'device.appearance': ({ team, user, onUserUpdated, onSelect }) => (
    <AppearanceSection user={user} onUserUpdated={onUserUpdated}>
      <ChatSettingsShortcut teamId={team?.id} onSelect={onSelect} />
      {team && <SpecialistPilotSetting teamId={team.id} userId={user.id} />}
    </AppearanceSection>
  ),
  'device.connectAi': ({ team }) => <ConnectAiSection teamId={team?.id} />,
  'device.deviceApps': ({ team }) => (team ? <DeviceAppsPage teamId={team.id} /> : null),
  'device.updates': () => <UpdatesSection />,
  'device.privacy': () => <PrivacySection />,
  'device.localExec': ({ team, onOpenConversation }) => (
    <>
      <LocalExecSection currentTeamId={team?.id} onOpenConversation={onOpenConversation} />
      <AgentCredentialsCard />
      <NativeControlSection />
      <MoveFilesPreference />
    </>
  ),
}

export function SettingsSectionBody({ section, ...props }: SectionProps & { section: string }) {
  return SECTIONS[section]?.(props) ?? null
}
