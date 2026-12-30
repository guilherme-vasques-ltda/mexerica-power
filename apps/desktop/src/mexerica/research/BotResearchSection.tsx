import { Switch } from '../../components/ui/Switch'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { requestSettingsSection } from '../settings-link/openSettings'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { hasWorkingKey, RESEARCH_SERVICE_INFO } from './contract'
import { ManagedSourceSettings } from './ManagedSourceSettings'
import { RESEARCH_SETTINGS_SECTION } from './settings-nav'
import { useResearchChange, useResearchOffer, useResearchState } from './use-research'

/** A Bot's web research, for its maker: yes or no per service; the one in use is picked in Settings. */
export function BotResearchSection({ bot, owned }: { bot: string; owned: boolean }) {
  const userId = useCurrentUser()?.id ?? ''
  const offer = useResearchOffer(owned ? userId : '')
  const state = useResearchState(userId, Boolean(owned && offer)).data
  const change = useResearchChange(userId)

  if (!owned || !offer || !state) return null

  return (
    <SettingsCard
      title={t('Web research')}
      description={t('Which of your services this Bot may search the web with.')}
      footer={
        <button
          type="button"
          onClick={() => requestSettingsSection(RESEARCH_SETTINGS_SECTION)}
          className="rounded underline outline-none hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          {t('Open Web research')}
        </button>
      }
    >
      {offer.services.map((service) => {
        const { name } = RESEARCH_SERVICE_INFO[service]
        const allowed = state.bots[service].includes(bot)
        const works = hasWorkingKey(state, service)
        const description = !works
          ? t('No working key. Add one in Settings > Web research.')
          : state.active === service
            ? t('In use. This Bot searches with it when turned on here.')
            : t('Not in use now. Pick it in Settings > Web research.')

        return (
          <SettingsRow
            key={service}
            label={name}
            description={description}
            control={
              <Switch
                checked={allowed}
                disabled={!works && !allowed}
                label={t('{name} for this Bot', { name })}
                onChange={(on) => {
                  if (change.isPending) return
                  change.mutate({ kind: 'bot', botId: bot, services: { [service]: on } })
                }}
              />
            }
          />
        )
      })}
      {offer.managedSources && <ManagedSourceSettings botId={bot} userId={userId} />}
    </SettingsCard>
  )
}
