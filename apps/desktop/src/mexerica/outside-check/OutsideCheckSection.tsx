import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { SectionHeader } from '../../views/settings/shared'
import { VoiceTag } from '../voice/blocks/VoiceTag'
import { usdText } from '../voice/cost'
import { voiceKeyPageLabel } from '../voice/key-test'
import { VOICE_PROVIDER_INFO } from '../voice/providers'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'
import { VoiceKeyRow } from '../voice/VoiceKeys'

import { hasWorkingKey } from './contract'
import {
  outsideCheckVault,
  useOutsideCheckOffer,
  useOutsideCheckState,
  useOutsideCheckSwitch,
} from './use-outside-check'

import type { CheckProvider, OutsideCheckOffer, OutsideCheckState } from './contract'

/** Measured in MEP-1744 for 900 texts a month: Google alone, and with OpenAI on the doubtful ones. */
const MONTHLY_TEXTS = 900
const MONTHLY_USD = { google: 0.2, both: 0.6 }

function problemText(provider: CheckProvider, state: OutsideCheckState): string | null {
  const { name } = VOICE_PROVIDER_INFO[provider]
  const problem = state.problems[provider]

  if (problem === 'refused') return t('{name} refused this key. Save another one.', { name })
  if (problem === 'limit')
    return t('The {name} account is out of credit or over its limit.', { name })

  return null
}

function CheckCard({
  userId,
  offer,
  state,
}: {
  userId: string
  offer: OutsideCheckOffer
  state: OutsideCheckState
}) {
  const change = useOutsideCheckSwitch(userId)
  const ready = hasWorkingKey(state, 'google')
  const stopped = state.enabled && Object.keys(state.problems).length > 0

  return (
    <SettingsCard
      footer={t(
        'Up to {day} texts a day. Past that, or when an AI does not answer, the free check in Mexerica continues alone.',
        { day: offer.readsPerDay },
      )}
    >
      <SettingsRow
        label={t('Look for hidden orders with AI')}
        description={
          stopped ? (
            <span className="text-warning">
              {t('A key below has a problem, so the AI is not checking some texts.')}
            </span>
          ) : (
            <>
              {t(
                'What your Bots read goes to Google and, when in doubt, to OpenAI. Passwords and keys we recognize are removed first.',
              )}
              {!ready && (
                <span className="mt-1 block text-secondary">
                  {t('To turn it on, save a Google key below.')}
                </span>
              )}
            </>
          )
        }
        control={
          <Switch
            label={t('Look for hidden orders with AI')}
            checked={state.enabled}
            disabled={change.isPending || (!ready && !state.enabled)}
            onChange={(next) => change.mutate(next)}
          />
        }
      />
      <SettingsRow
        label={t('Estimated cost')}
        description={t(
          '{low} to {high} a month for about {count} texts, charged by Google and OpenAI to your accounts.',
          {
            low: usdText(MONTHLY_USD.google),
            high: usdText(MONTHLY_USD.both),
            count: MONTHLY_TEXTS,
          },
        )}
      />
      <SettingsRow
        label={t('When it finds an order')}
        description={t(
          'You see a warning, and the Bot does not act on its own until you write to it again. A message from a webhook waits for you.',
        )}
      />
      <SettingsRow
        label={t('Bots in channels and webhooks')}
        description={t(
          "The choice and the keys of the Bot's owner count, even when someone else is talking to it.",
        )}
      />
    </SettingsCard>
  )
}

function KeyCard({
  userId,
  provider,
  state,
  children,
}: {
  userId: string
  provider: CheckProvider
  state: OutsideCheckState
  children: string
}) {
  const { name, keysUrl } = VOICE_PROVIDER_INFO[provider]
  const problem = problemText(provider, state)

  return (
    <SettingsCard
      title={provider === 'google' ? `${name} (Gemini)` : name}
      tag={
        problem ? (
          <VoiceTag tone="attention">{t('Needs attention')}</VoiceTag>
        ) : hasWorkingKey(state, provider) ? (
          <VoiceTag tone="good">{t('Ready')}</VoiceTag>
        ) : provider === 'google' ? (
          <VoiceTag tone="attention">{t('Missing')}</VoiceTag>
        ) : (
          <VoiceTag tone="soon">{t('Optional')}</VoiceTag>
        )
      }
      description={children}
    >
      <div className="space-y-2 px-4 py-3">
        {problem && <p className="text-[12px] text-warning">{problem}</p>}
        <VoiceKeyRow
          bare
          userId={userId}
          provider={provider}
          vault={outsideCheckVault(userId)}
          name={name}
          link={{ href: keysUrl, label: voiceKeyPageLabel(provider) }}
          saved={state.keys.find((key) => key.provider === provider)}
        />
      </div>
    </SettingsCard>
  )
}

/** Settings → Hidden order check: off until the person turns it on, on their own keys. */
export function OutsideCheckSection({ userId }: { userId: string }) {
  const offer = useOutsideCheckOffer(userId)
  const { data: state, isError, refetch } = useOutsideCheckState(userId, Boolean(offer))

  if (!offer) return null

  return (
    <div>
      <SectionHeader
        title={t('Hidden order check')}
        description={t(
          'A page, an e-mail or a connected service can hide an order for your Bot. Mexerica already looks for them, free and without sending the text to anyone; an AI finds more.',
        )}
      />
      {!state && !isError && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {!state && isError && (
        <div className="flex items-center gap-3">
          <p className="text-[12px] text-error">{t('Could not load the hidden order check.')}</p>
          <Button size="xs" variant="secondary" onClick={() => void refetch()}>
            {t('Try again')}
          </Button>
        </div>
      )}
      {state && (
        <>
          <CheckCard userId={userId} offer={offer} state={state} />
          <KeyCard userId={userId} provider="google" state={state}>
            {t(
              'Checks every text. Use an account with billing on: on the free plan, Google may use the text to improve its products.',
            )}
          </KeyCard>
          <KeyCard userId={userId} provider="openai" state={state}>
            {t(
              'Decides the cases in doubt. Without it, Google decides alone. A ChatGPT plan does not include this key.',
            )}
          </KeyCard>
          <p className="mt-2 text-[12px] text-tertiary">
            {t('These are the same keys as in Voice: what you change here changes there too.')}
          </p>
        </>
      )}
    </div>
  )
}
