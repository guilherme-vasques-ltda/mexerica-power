import { Popover } from '@base-ui/react/popover'

import { t, locale } from '../../i18n'
import { Button } from '../../components/ui/button'

import type { WorkExecution } from './types'
import type { ReactNode } from 'react'

const SETTINGS = [
  ['model', () => t('Model')],
  ['effort', () => t('Effort')],
  ['fast', () => t('Fast mode')],
] as const

const origin = (chosen: boolean) => (chosen ? t('chosen|setting') : t('inherited|setting'))

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-0.5">
      <h4 className="text-[11px] font-medium text-tertiary">{title}</h4>
      {children}
    </section>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <p className="break-words">
      <span className="text-tertiary">{label}: </span>
      <bdi>{value}</bdi>
    </p>
  )
}

function Asked({ asked }: { asked: WorkExecution['asked'] }) {
  if (!asked) return <p>{t('Nothing was recorded when this was delegated.')}</p>

  return (
    <>
      {asked.runtimeLabel && (
        <Row label={t('Agent')} value={`${asked.runtimeLabel} (${origin(asked.agentChosen)})`} />
      )}
      {SETTINGS.map(([key, label]) => {
        const setting = asked[key]

        return (
          setting && (
            <Row
              key={key}
              label={label()}
              value={`${setting.value} (${origin(setting.source === 'chosen')})`}
            />
          )
        )
      })}
    </>
  )
}

function Confirmed({ turn }: { turn: WorkExecution['lastTurn'] }) {
  if (!turn) return <p>{t('No turn has been recorded yet.')}</p>

  return (
    <>
      <p className="text-tertiary">{new Date(turn.at).toLocaleString(locale)}</p>
      {turn.models ? (
        <>
          {turn.models.map((model) => (
            <Row key={model} label={t('Model')} value={model} />
          ))}
          {turn.modelSource !== 'responded' && (
            <p>{t('The connection does not confirm which model answered.')}</p>
          )}
        </>
      ) : (
        <p>{t('The connection did not report the model.')}</p>
      )}
      {turn.runtimeLabel && <Row label={t('Ran on')} value={turn.runtimeLabel} />}
      {turn.ended === 'interrupted' && <p>{t('The turn was interrupted.')}</p>}
      {turn.ended === 'failed' && <p>{t('The turn failed.')}</p>}
    </>
  )
}

export function ExecutionDetails({
  execution,
  onOpen,
}: {
  execution: WorkExecution
  onOpen: () => void
}) {
  const { asked, lastTurn } = execution
  const refused = SETTINGS.filter(([key]) => asked?.[key]?.applied === false)

  return (
    <div className="flex flex-col gap-2 text-[12px] text-main">
      <Popover.Title className="text-[13px] font-medium">{t('Model and computer')}</Popover.Title>
      {lastTurn?.comparison === 'different' && (
        <p role="status" className="text-warning">
          {t('The model reported is not the one asked for.')}{' '}
          {lastTurn.repicked && t('The model was changed after this was delegated.')}
        </p>
      )}
      {lastTurn?.comparison === 'unknown' && (
        <p>{t('These two model names cannot be compared.')}</p>
      )}
      <Part title={t('Asked for when delegated')}>
        <Asked asked={asked} />
      </Part>
      <Part
        title={
          lastTurn?.models && lastTurn.modelSource === 'responded'
            ? t('Confirmed in the last turn')
            : t('Last turn')
        }
      >
        <Confirmed turn={lastTurn} />
      </Part>
      {refused.length > 0 && (
        <Part title={t('Could not be applied')}>
          {refused.map(([key, label]) => (
            <Row key={key} label={label()} value={asked?.[key]?.value ?? ''} />
          ))}
        </Part>
      )}
      {(asked?.effort || asked?.fast) && (
        <p className="text-tertiary">
          {t('Effort and fast mode are not confirmed by connections.')}
        </p>
      )}
      <Button size="sm" variant="secondary" className="self-start" onClick={onOpen}>
        {t('Open this step')}
      </Button>
    </div>
  )
}
