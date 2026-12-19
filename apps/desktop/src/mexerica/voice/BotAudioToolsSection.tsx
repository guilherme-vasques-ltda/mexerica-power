import { Switch } from '../../components/ui/Switch'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { requestSettingsSection } from '../settings-link/openSettings'

import { VOICE_PROVIDER_INFO } from './providers'
import { SettingsCard, SettingsRow } from './SettingsCard'
import { useBotAudioTools, useSaveBotAudioTools } from './use-audio-tools'
import { useVoiceCapabilities } from './use-voice'

/** A Bot's audio tools, for its maker: yes or no per service; the tools are chosen in Voice. */
export function BotAudioToolsSection({
  teamId,
  bot,
  owned,
}: {
  teamId: string
  bot: string
  owned: boolean
}) {
  const userId = useCurrentUser()?.id ?? ''
  const offer = useVoiceCapabilities(userId)?.audioTools
  const offered = Boolean(owned && offer)
  const view = useBotAudioTools(userId, teamId, bot, offered).data
  const save = useSaveBotAudioTools(userId, teamId, bot)

  if (!offered || !offer || !view) return null

  return (
    <SettingsCard
      title={t('Audio tools')}
      description={t(
        'What this Bot may create with audio. The tools of each service are chosen in Settings > Voice.',
      )}
    >
      {offer.services.map((service) => {
        const name = VOICE_PROVIDER_INFO[service].name
        const state = view[service]

        return state?.enabled ? (
          <SettingsRow
            key={service}
            label={name}
            description={state.allowed ? t('This Bot can use it.') : t('This Bot does not use it.')}
            control={
              <Switch
                checked={state.allowed}
                disabled={save.isPending}
                label={t('{name} for this Bot', { name })}
                onChange={(allowed) => save.mutate({ [service]: allowed })}
              />
            }
          />
        ) : (
          <SettingsRow
            key={service}
            label={name}
            description={t('Turned off in Settings > Voice.')}
            control={
              <button
                type="button"
                onClick={() => requestSettingsSection('account.voice')}
                className="rounded-md px-2 py-1 text-[12px] text-secondary outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
              >
                {t('Open Voice')}
              </button>
            }
          />
        )
      })}
    </SettingsCard>
  )
}
