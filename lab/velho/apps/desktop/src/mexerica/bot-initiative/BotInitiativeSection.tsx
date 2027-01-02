import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { minuteOptions } from '../berga/brief-model'
import { clockLabel, useClockPresentation } from '../clock-format/preference'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { useBotInitiative, useSetBotInitiative, useTestBotInitiative } from './useBotInitiative'

import type {
  BotInitiative,
  InitiativeDecision,
  InitiativeTest,
} from '../../../shared/mexerica/bot-initiative'

const dateTime = { dateStyle: 'medium', timeStyle: 'short' } as const

function decisionLabel(result: InitiativeDecision['result']): string {
  switch (result) {
    case 'spoke':
      return t('Wrote to you')
    case 'quiet':
      return t('Stayed quiet')
    case 'failed':
      return t('Could not check')
  }
}

function testLabel(test: InitiativeTest): string {
  switch (test.result) {
    case 'nothing':
      return t('Nothing new to bring up now.')
    case 'limit':
      return t('The AI checks of today are used up. Try again tomorrow.')
    case 'quiet':
      return t('It would stay quiet.')
    case 'speak':
      return t('It would write:')
  }
}

function QuietHours({ bot, state }: { bot: string; state: BotInitiative }) {
  const save = useSetBotInitiative(bot)
  const { quietStart, quietEnd } = state
  const change = (next: { quietStart?: number; quietEnd?: number }) => {
    if (!save.isPending) save.mutate(next)
  }

  return (
    <SettingsRow
      label={t('Quiet hours')}
      description={
        quietStart === quietEnd
          ? t('Same start and end: no quiet hours.')
          : t('It does not write to you in these hours.')
      }
      control={
        <div className="flex items-center gap-2 text-[12px]">
          <AppSelect
            size="sm"
            ariaLabel={t('Quiet hours start')}
            value={String(quietStart)}
            options={minuteOptions(quietStart)}
            onValueChange={(value) => change({ quietStart: Number(value) })}
          />
          <span className="text-secondary">{t('to')}</span>
          <AppSelect
            size="sm"
            ariaLabel={t('Quiet hours end')}
            value={String(quietEnd)}
            options={minuteOptions(quietEnd)}
            onValueChange={(value) => change({ quietEnd: Number(value) })}
          />
        </div>
      }
    />
  )
}

function TryIt({ bot, checks }: { bot: string; checks: number }) {
  const test = useTestBotInitiative(bot)

  return (
    <SettingsRow
      label={t('See what it would say now')}
      description={t('Nothing is sent. Uses one of the {count} AI checks of the day.', {
        count: checks,
      })}
      control={
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={test.isPending}
          focusableWhenDisabled
          onClick={() => test.mutate()}
        >
          {test.isPending ? t('Testing…') : t('Test')}
        </Button>
      }
    >
      {(test.data || test.isError) && (
        <div role="status" className="space-y-1 text-[12px] text-secondary">
          <p>{test.data ? testLabel(test.data) : t('Could not test now. Try again.')}</p>
          {test.data?.result === 'speak' && (
            <p dir="auto" className="break-words text-[13px] text-main">
              {test.data.message}
            </p>
          )}
          {test.data && 'reason' in test.data && (
            <p dir="auto" className="break-words text-tertiary">
              {test.data.reason}
            </p>
          )}
        </div>
      )}
    </SettingsRow>
  )
}

function Decisions({ decisions }: { decisions: InitiativeDecision[] }) {
  useClockPresentation()

  return (
    <div className="px-4 py-3">
      <p id="bot-initiative-decisions" className="text-[13px] text-main">
        {t('Latest decisions')}
      </p>
      <ul
        aria-labelledby="bot-initiative-decisions"
        className="mt-1 space-y-1 text-[12px] text-secondary"
      >
        {decisions.slice(0, 5).map(({ at, result, reason }) => (
          <li key={at} className="break-words">
            {clockLabel(at, dateTime)} · {decisionLabel(result)}
            {reason && (
              <span dir="auto" className="block text-tertiary">
                {reason}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Whether this Bot may write first (MEP-1769): off until its maker turns it on. It only talks. */
export function BotInitiativeSection({ bot, owned }: { bot: string; owned: boolean }) {
  const read = useBotInitiative(bot, owned)
  const save = useSetBotInitiative(bot)

  if (!owned) return null
  if (read.isError)
    return (
      <SettingsCard title={t('Start conversations')}>
        <SettingsRow
          label={t('Could not load this setting.')}
          control={
            <Button type="button" variant="ghost" size="sm" onClick={() => void read.refetch()}>
              {t('Try again')}
            </Button>
          }
        />
      </SettingsCard>
    )
  if (!read.data?.supported) return null
  const state = read.data
  const { available, deletionPending, enabled, limits, turnedOffAt, decisions } = state
  const label = t('Let this Bot write to you first')

  return (
    <SettingsCard
      title={t('Start conversations')}
      description={t(
        'Only about its own work: a question waiting for you, a finished job or a deadline. It only talks and never acts on its own.',
      )}
    >
      <SettingsRow
        label={label}
        description={
          deletionPending
            ? t('Your account is being deleted, so this Bot does not write to you.')
            : !available
              ? t('Only for a Bot that has a private chat with you alone.')
              : !enabled && turnedOffAt
                ? t('Turned off after {count} messages without an answer from you.', {
                    count: limits.ignored,
                  })
                : t('Up to {bot} messages a day, and {all} a day from all your Bots together.', {
                    bot: limits.perBot,
                    all: limits.perPerson,
                  })
        }
        control={
          <Switch
            checked={enabled}
            disabled={!available && !enabled}
            label={label}
            onChange={(on) => {
              if (!save.isPending) save.mutate({ enabled: on })
            }}
          />
        }
      />
      {enabled && !deletionPending && <QuietHours bot={bot} state={state} />}
      {enabled && available && <TryIt bot={bot} checks={limits.asksPerBot} />}
      {decisions.length > 0 && <Decisions decisions={decisions} />}
    </SettingsCard>
  )
}
