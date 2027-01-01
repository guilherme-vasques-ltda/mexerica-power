// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { BotReactionsSection } from '../../mexerica/reactions/BotReactionsSection'
import { hasComputer } from '../../mexerica/computer/here'
import { VaultInApp } from '../../mexerica/computer/VaultInApp'
import { ConnectAiSection } from '../../mexerica/connect-ai/ConnectAiSection'
import { MoveFilesPreference } from '../../mexerica/conversation-move/MoveFilesPreference'
import { OutsideCheckSection } from '../../mexerica/outside-check/OutsideCheckSection'
import { ImageSettingsSection } from '../../mexerica/images/ImageSettingsSection'
import { ResearchSettingsSection } from '../../mexerica/research/ResearchSettingsSection'
import { SecuritySection } from '../../mexerica/security/SecuritySection'
import { DeviceAppsPage } from '../../mexerica/device-apps/DeviceAppsPage'
import { AppearanceOptions } from '../../mexerica/settings/AppearanceOptions'
import { MoreOptions } from '../../mexerica/settings/MoreOptions'
import { TimeFormatPreference } from '../../mexerica/settings/TimeFormatPreference'
import { ServiceKeysSection } from '../../mexerica/service-keys/ServiceKeysSection'
import { VoiceSettingsSection } from '../../mexerica/voice/VoiceSettingsSection'

import { GeneralSection } from './GeneralSection'
import { LocalExecSection } from './LocalExecSection'
import { LocalSetupSection } from './LocalSetupSection'
import { AppearanceSection } from './personalSections'
import { NativeControlSection } from './NativeControlSection'
import { PrivacySection } from './PrivacySection'
import { ProfileSection } from './ProfileSection'
import { SignedInDevicesSection } from './SignedInDevicesSection'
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
  'account.keys': ({ user, team }) => <ServiceKeysSection userId={user.id} team={team} />,
  'account.vault': ({ user }) =>
    hasComputer() ? <VaultSection userId={user.id} /> : <VaultInApp />,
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
      <TimeFormatPreference />
      <MoreOptions>
        <AppearanceOptions
          teamId={team?.id}
          teamName={team?.name}
          userId={user.id}
          onSelect={onSelect}
        />
      </MoreOptions>
    </AppearanceSection>
  ),
  'device.connectAi': ({ team }) => <ConnectAiSection teamId={team?.id} />,
  'device.deviceApps': ({ team }) => (team ? <DeviceAppsPage teamId={team.id} /> : null),
  'device.privacy': () => <PrivacySection />,
  'device.localExec': ({ team, onOpenConversation }) => (
    <>
      <LocalExecSection currentTeamId={team?.id} onOpenConversation={onOpenConversation} />
      <MoreOptions>
        <NativeControlSection />
        <MoveFilesPreference />
      </MoreOptions>
    </>
  ),
}

export function SettingsSectionBody({ section, ...props }: SectionProps & { section: string }) {
  return SECTIONS[section]?.(props) ?? null
}
