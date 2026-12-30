import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'
import { OwnBotPicker } from '../voice/blocks/OwnBotPicker'
import { SettingsCard } from '../voice/SettingsCard'
import { VoiceKeyRow } from '../voice/VoiceKeys'

import { FAL } from './contract'
import { useFalGrantChange, useFalGrants } from './use-fal-grant'
import { imageVault, useImageBotChange, useImageOffer, useImageState } from './use-images'

/** Settings → Image creation: the fal.ai key and which Bots may ask for an image. */
export function ImageSettingsSection({
  userId,
  teamId,
}: {
  userId: string
  teamId: string | undefined
}) {
  const offer = useImageOffer(userId)
  const { data: state, isError, refetch } = useImageState(userId, Boolean(offer))
  const change = useImageBotChange(userId)
  const grants = useFalGrants(userId, Boolean(offer)).data
  const grant = useFalGrantChange(userId)

  if (!offer) return null

  return (
    <div>
      <SectionHeader
        title={t('Image creation')}
        description={t(
          'Your Bots create images from a text with your own fal.ai key. Saving the key lets no Bot in, and each image waits for your confirmation in the chat. The key is stored encrypted and never reaches a Bot.',
        )}
      />
      {!state && !isError && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {!state && isError && (
        <div className="flex items-center gap-3">
          <p className="text-[12px] text-error">{t('Could not load image creation.')}</p>
          <Button size="xs" variant="secondary" onClick={() => void refetch()}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {state && (
        <SettingsCard
          title={FAL.name}
          footer={t(
            'Model: {model}. Each Bot creates up to {count} images per day. fal.ai bills your account.',
            { model: offer.model, count: offer.perDay },
          )}
        >
          <div className="px-4 py-3">
            <VoiceKeyRow
              bare
              userId={userId}
              provider="fal"
              vault={imageVault(userId)}
              name={FAL.name}
              link={{
                href: FAL.keysUrl,
                label: t('Get a key in the {place}', { place: FAL.name }),
              }}
              saved={state.key ?? undefined}
            />
          </div>
          {state.key && teamId && (
            <OwnBotPicker
              teamId={teamId}
              picked={state.bots}
              disabled={change.isPending}
              onToggle={(botId, allowed) => change.mutate({ botId, allowed })}
            />
          )}
          {state.key && teamId && grants && (
            <OwnBotPicker
              teamId={teamId}
              picked={grants}
              disabled={grant.isPending}
              onToggle={(sessionId, allowed) => grant.mutate({ teamId, sessionId, allowed })}
              label={t('Which Agents can use the key for videos and other requests')}
              hint={t('The Agent asks for your approval in the chat before it spends.')}
            />
          )}
        </SettingsCard>
      )}
    </div>
  )
}
