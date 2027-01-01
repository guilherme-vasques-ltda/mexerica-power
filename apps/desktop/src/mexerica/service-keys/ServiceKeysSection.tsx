import { useState } from 'react'

import { t } from '../../i18n'
import { GoogleOAuthClientCard } from '../../views/settings/GoogleOAuthClientCard'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { AgentCredentialsCard } from '../agent-credentials/AgentCredentialsCard'
import { FAL } from '../images/contract'
import { imageVault, useImageOffer, useImageState } from '../images/use-images'
import { RecallByokCard } from '../meetings/RecallByokCard'
import { RESEARCH_SERVICE_INFO } from '../research/contract'
import { researchVault, useResearchOffer, useResearchState } from '../research/use-research'
import { MoreOptions } from '../settings/MoreOptions'
import { AccountRow } from '../voice/blocks/AccountRow'
import { useVoiceAccounts } from '../voice/blocks/use-voice-accounts'
import { VoiceKeyList } from '../voice/blocks/VoiceKeyList'
import { useVoiceCapabilities } from '../voice/use-voice'
import { VoiceKeyRow } from '../voice/VoiceKeys'

import type { AtlasTeam } from '../../types'
import type { VoiceCapabilities } from '../voice/contract'
import type { SavedKey } from '../voice/saved-keys'
import type { KeyVault } from '../voice/use-voice'

type Choice = { selected: string | undefined; onToggle: (provider: string) => void }

function VoiceServiceKeys({
  userId,
  voice,
  ...choice
}: Choice & { userId: string; voice: VoiceCapabilities }) {
  const accounts = useVoiceAccounts(userId, voice)

  return <VoiceKeyList userId={userId} voice={voice} accounts={accounts} {...choice} />
}

function KeyLine<P extends string>({
  userId,
  provider,
  name,
  use,
  keysUrl,
  vault,
  saved,
  selected,
  onToggle,
}: Choice & {
  userId: string
  provider: P
  name: string
  use: string
  keysUrl: string
  vault: KeyVault<P>
  saved: SavedKey<P> | undefined
}) {
  return (
    <AccountRow
      provider={provider}
      name={name}
      uses={[use]}
      status={saved?.status}
      open={selected === provider}
      onToggle={() => onToggle(provider)}
    >
      <VoiceKeyRow
        bare
        hideKeySuffix
        userId={userId}
        provider={provider}
        vault={vault}
        name={name}
        link={{ href: keysUrl, label: t('Get a key in the {place}', { place: name }) }}
        saved={saved}
      />
    </AccountRow>
  )
}

/** Keys and passwords: the key of every service the Bots use, saved where each feature reads it. */
export function ServiceKeysSection({
  userId,
  team,
}: {
  userId: string
  team: AtlasTeam | undefined
}) {
  const voice = useVoiceCapabilities(userId, team?.id)
  const research = useResearchOffer(userId)
  const researchState = useResearchState(userId, Boolean(research))
  const images = useImageOffer(userId)
  const imageState = useImageState(userId, Boolean(images))
  const [selected, setSelected] = useState<string>()
  const choice = {
    selected,
    onToggle: (provider: string) =>
      setSelected((current) => (current === provider ? undefined : provider)),
  }

  return (
    <div>
      {(voice || research || images) && (
        <>
          <SectionHeader
            title={t('Service keys')}
            description={t(
              'What your Bots use from each service is charged to your account there. A key is stored encrypted and never shown again.',
            )}
          />
          <div className="space-y-1">
            {voice && <VoiceServiceKeys userId={userId} voice={voice} {...choice} />}
            <ul className="space-y-1">
              {researchState.data &&
                research?.services.map((service) => (
                  <KeyLine
                    key={service}
                    userId={userId}
                    provider={service}
                    name={RESEARCH_SERVICE_INFO[service].name}
                    use={t('Web research')}
                    keysUrl={RESEARCH_SERVICE_INFO[service].keysUrl}
                    vault={researchVault(userId)}
                    saved={researchState.data.keys.find((key) => key.provider === service)}
                    {...choice}
                  />
                ))}
              {images && imageState.data && (
                <KeyLine
                  userId={userId}
                  provider="fal"
                  name={FAL.name}
                  use={t('Image creation')}
                  keysUrl={FAL.keysUrl}
                  vault={imageVault(userId)}
                  saved={imageState.data.key ?? undefined}
                  {...choice}
                />
              )}
            </ul>
            {(researchState.isError || imageState.isError) && (
              <LoadFailed
                message={t('Could not load your saved keys.')}
                onRetry={() => {
                  if (researchState.isError) void researchState.refetch()
                  if (imageState.isError) void imageState.refetch()
                }}
              />
            )}
          </div>
        </>
      )}
      <MoreOptions>
        <AgentCredentialsCard />
        {team && <GoogleOAuthClientCard key={team.id} team={team} />}
        {team && <RecallByokCard key={`recall:${team.id}`} team={team} />}
      </MoreOptions>
    </div>
  )
}
