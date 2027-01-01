import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'
import { OwnBotPicker } from '../voice/blocks/OwnBotPicker'
import { VoiceTag } from '../voice/blocks/VoiceTag'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'
import { VoiceKeyRow } from '../voice/VoiceKeys'

import { hasWorkingKey, RESEARCH_SERVICE_INFO } from './contract'
import {
  researchVault,
  useResearchChange,
  useResearchOffer,
  useResearchState,
} from './use-research'

import type { ResearchOffer, ResearchService, ResearchState } from './contract'

const NONE = 'none'

/** Which service the Bots use: one or none, never two. */
function ActiveService({
  userId,
  offer,
  state,
}: {
  userId: string
  offer: ResearchOffer
  state: ResearchState
}) {
  const change = useResearchChange(userId)
  const ready = offer.services.filter((service) => hasWorkingKey(state, service))
  const options = [
    { value: NONE, label: t('None|research') },
    ...offer.services.map((service) => ({
      value: service,
      label: RESEARCH_SERVICE_INFO[service].name,
      disabled: !ready.includes(service),
    })),
  ]
  const broken = state.active !== null && !ready.includes(state.active)

  return (
    <SettingsCard
      title={t('Service in use')}
      footer={t(
        'Each Bot makes up to {turn} searches and page reads per message, and {day} per day. The service bills your account.',
        { turn: offer.callsPerTurn, day: offer.callsPerDay },
      )}
    >
      <SettingsRow
        label={t('Search the web with')}
        description={
          broken ? (
            <span className="text-warning">
              {t('The key of this service stopped working, so your Bots do not search.')}
            </span>
          ) : state.active ? (
            t('Only this service is used. If it fails, the Bot tells you and tries no other.')
          ) : ready.length ? (
            t('With none, your Bots do not search.')
          ) : (
            t('Save a key below to pick a service.')
          )
        }
        control={
          <AppSelect
            size="sm"
            className="w-40"
            value={state.active ?? NONE}
            options={options}
            disabled={!ready.length && !state.active}
            onValueChange={(value) => {
              const service = offer.services.find((one) => one === value) ?? null

              if (!change.isPending && service !== state.active)
                change.mutate({ kind: 'active', service })
            }}
            ariaLabel={t('Service in use')}
          />
        }
      />
    </SettingsCard>
  )
}

function ServiceCard({
  userId,
  teamId,
  service,
  state,
}: {
  userId: string
  teamId: string | undefined
  service: ResearchService
  state: ResearchState
}) {
  const { name, keysUrl } = RESEARCH_SERVICE_INFO[service]
  const saved = state.keys.find((key) => key.provider === service)
  const change = useResearchChange(userId)

  return (
    <SettingsCard
      title={name}
      tag={
        state.active === service && saved?.status === 'ok' ? (
          <VoiceTag tone="good">{t('In use|research')}</VoiceTag>
        ) : undefined
      }
    >
      <div className="px-4 py-3">
        <VoiceKeyRow
          bare
          userId={userId}
          provider={service}
          vault={researchVault(userId)}
          name={name}
          link={{ href: keysUrl, label: t('Get a key in the {place}', { place: name }) }}
          saved={saved}
        />
      </div>
      {saved && teamId && (
        <OwnBotPicker
          teamId={teamId}
          picked={state.bots[service]}
          disabled={change.isPending}
          hint={t(
            'In messages you send to the Bot yourself, and in the routines a complete Bot brought.',
          )}
          onToggle={(botId, on) =>
            change.mutate({ kind: 'bot', botId, services: { [service]: on } })
          }
        />
      )}
    </SettingsCard>
  )
}

/** Settings → Web research: the keys, the one service in use and which Bots may search. */
export function ResearchSettingsSection({
  userId,
  teamId,
}: {
  userId: string
  teamId: string | undefined
}) {
  const offer = useResearchOffer(userId)
  const { data: state, isError, refetch } = useResearchState(userId, Boolean(offer))

  if (!offer) return null

  return (
    <div>
      <SectionHeader
        title={t('Web research')}
        description={t(
          'Your Bots search the web with your own key. The service in use receives what they search for. The key is stored encrypted and never reaches a Bot.',
        )}
      />
      {!state && !isError && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {!state && isError && (
        <div className="flex items-center gap-3">
          <p className="text-[12px] text-error">{t('Could not load web research.')}</p>
          <Button size="xs" variant="secondary" onClick={() => void refetch()}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {state && (
        <>
          <ActiveService userId={userId} offer={offer} state={state} />
          {offer.services.map((service) => (
            <ServiceCard
              key={service}
              userId={userId}
              teamId={teamId}
              service={service}
              state={state}
            />
          ))}
        </>
      )}
    </div>
  )
}
