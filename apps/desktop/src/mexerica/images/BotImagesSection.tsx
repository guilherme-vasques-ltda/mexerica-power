import { Switch } from '../../components/ui/Switch'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { requestSettingsSection } from '../settings-link/openSettings'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { IMAGE_SETTINGS_SECTION } from './settings-nav'
import { useFalGrantChange, useFalGrants } from './use-fal-grant'
import { useImageBotChange, useImageOffer, useImageState } from './use-images'

/** Whether a Bot may ask for images, for its maker; the key itself is saved in Settings. */
export function BotImagesSection({
  teamId,
  bot,
  owned,
}: {
  teamId?: string
  bot: string
  owned: boolean
}) {
  const userId = useCurrentUser()?.id ?? ''
  const offer = useImageOffer(owned ? userId : '')
  const state = useImageState(userId, Boolean(owned && offer)).data
  const change = useImageBotChange(userId)
  const grants = useFalGrants(userId, Boolean(owned && offer)).data
  const grant = useFalGrantChange(userId)

  if (!owned || !offer || !state) return null
  const allowed = state.bots.includes(bot)
  const works = state.key?.status === 'ok'
  const granted = grants?.includes(bot) ?? false

  return (
    <SettingsCard
      title={t('Image creation')}
      footer={
        <button
          type="button"
          onClick={() => requestSettingsSection(IMAGE_SETTINGS_SECTION)}
          className="rounded underline outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          {t('Open Image creation')}
        </button>
      }
    >
      <SettingsRow
        label={t('Create images with fal.ai')}
        description={
          works
            ? t('This Bot asks for an image from a text, and you confirm each one in the chat.')
            : t('No working key. Add one in Settings > Image creation.')
        }
        control={
          <Switch
            checked={allowed}
            disabled={change.isPending || (!works && !allowed)}
            label={t('Create images with fal.ai')}
            onChange={(on) => change.mutate({ botId: bot, allowed: on })}
          />
        }
      />
      {teamId && grants && (
        <SettingsRow
          label={t('Use the key for videos and other requests')}
          description={t('The Agent asks for your approval in the chat before it spends.')}
          control={
            <Switch
              checked={granted}
              disabled={grant.isPending || (!works && !granted)}
              label={t('Use the key for videos and other requests')}
              onChange={(allowed) => grant.mutate({ teamId, sessionId: bot, allowed })}
            />
          }
        />
      )}
    </SettingsCard>
  )
}
