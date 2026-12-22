import { t } from '../../../i18n'
import { SettingsCard } from '../SettingsCard'

import { AudioServiceCard } from './AudioServiceCard'
import { VoiceTag } from './VoiceTag'

import type { AudioToolsOffer } from '../audio-tools'
import type { VoiceKey } from '../contract'

/**
 * Audio tools for Bots: each service the server offers, switched on by the person, with the tools
 * and the Bots that may use it. A server without the offer keeps it "coming soon".
 */
export function AudioToolsBlock({
  userId,
  teamId,
  offer,
  keys,
  onConnectElevenLabs,
}: {
  userId: string
  teamId: string | undefined
  offer: AudioToolsOffer | undefined
  keys: VoiceKey[] | undefined
  onConnectElevenLabs?: () => void
}) {
  if (!offer || !teamId)
    return (
      <SettingsCard
        title={t('Audio tools for Bots')}
        tag={<VoiceTag tone="soon">{t('Coming soon')}</VoiceTag>}
        description={t(
          'Soon your Bots will be able to create audio, like narration and voices, with a service you connect.',
        )}
      >
        <p className="px-4 py-3 text-[12px] text-tertiary">
          {t('Nothing to set up yet. Nothing here is used or billed.')}
        </p>
      </SettingsCard>
    )

  return (
    <SettingsCard
      title={t('Audio tools for Bots')}
      description={t(
        'Choose which Bots can narrate a text, create a sound effect or remove noise from a recording. These permissions do not change how a Bot speaks. Only ElevenLabs is available for these tools here.',
      )}
      footer={t(
        "Each use is billed to the provider account of the key you connected, up to {count} uses per Bot each day. In a team Bot, the Bot's creator pays.",
        { count: offer.dailyLimit },
      )}
    >
      {offer.services.map((service) => (
        <AudioServiceCard
          key={service}
          userId={userId}
          teamId={teamId}
          service={service}
          offer={offer}
          keys={keys}
          onConnect={service === 'elevenlabs' ? onConnectElevenLabs : undefined}
        />
      ))}
    </SettingsCard>
  )
}
