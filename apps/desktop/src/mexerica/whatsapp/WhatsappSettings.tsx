import { useState } from 'react'

import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'

import { powerText, sendModeText, waText, wakeText } from './texts'
import { useWhatsappChange } from './use-whatsapp'
import { SwitchRow, WhatsappTranscription } from './WhatsappTranscription'

import type { WhatsappCapabilities, WhatsappNumber } from './contract'
import type { ReactNode } from 'react'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-main">{label}</p>
      {children}
    </div>
  )
}

export function WhatsappSettings({
  teamId,
  bot,
  number,
  capabilities,
}: {
  teamId: string
  bot: string
  number: WhatsappNumber
  capabilities: WhatsappCapabilities
}) {
  const change = useWhatsappChange(teamId, bot)
  const { settings } = number
  const { min, max } = capabilities.intervalMinutes
  const [minutesText, setMinutesText] = useState(String(settings.intervalMinutes ?? ''))
  const save = (patch: Partial<NonNullable<WhatsappNumber['settings']>>) =>
    change.mutate({ kind: 'settings', settings: patch })
  const saveInterval = () => {
    const minutes = Number(minutesText)

    if (minutes === settings.intervalMinutes) return
    if (!Number.isInteger(minutes) || minutes < min || minutes > max) {
      setMinutesText(String(settings.intervalMinutes ?? ''))

      return toast.error(waText.intervalRange(min, max))
    }
    save({ intervalMinutes: minutes })
  }

  return (
    <div className="space-y-3">
      {capabilities.wake.length > 0 && (
        <Field label={waText.wake()}>
          <AppSelect
            ariaLabel={waText.wake()}
            value={settings.wake ?? ''}
            disabled={change.isPending}
            onValueChange={(wake) => save({ wake: capabilities.wake.find((w) => w === wake) })}
            options={capabilities.wake.map((wake) => ({ value: wake, label: wakeText[wake]() }))}
            size="sm"
          />
        </Field>
      )}
      {settings.wake === 'interval' && (
        <Field label={waText.interval()}>
          <InputGroup>
            <InputGroupInput
              aria-label={waText.interval()}
              className={`${fieldClass} h-8`}
              inputMode="numeric"
              value={minutesText}
              onChange={(event) => setMinutesText(event.target.value.replace(/\D/gu, ''))}
              onBlur={saveInterval}
            />
          </InputGroup>
        </Field>
      )}
      {capabilities.power.length > 0 && (
        <Field label={waText.power()}>
          <AppSelect
            ariaLabel={waText.power()}
            value={settings.power ?? ''}
            disabled={change.isPending}
            onValueChange={(power) => save({ power: capabilities.power.find((p) => p === power) })}
            options={capabilities.power.map((power) => ({
              value: power,
              label: powerText[power](),
            }))}
            size="sm"
          />
        </Field>
      )}
      {capabilities.sendModes.length > 0 && (
        <Field label={waText.sendMode()}>
          <AppSelect
            ariaLabel={waText.sendMode()}
            value={settings.sendMode ?? ''}
            disabled={change.isPending}
            onValueChange={(mode) =>
              save({ sendMode: capabilities.sendModes.find((m) => m === mode) })
            }
            options={capabilities.sendModes.map((mode) => ({
              value: mode,
              label: sendModeText[mode](),
            }))}
            size="sm"
          />
        </Field>
      )}
      {settings.retentionDays !== undefined && capabilities.retentionDays.length > 0 && (
        <Field label={waText.retention()}>
          <AppSelect
            ariaLabel={waText.retention()}
            value={settings.retentionChosen === false ? '' : String(settings.retentionDays)}
            placeholder={waText.retentionUnset()}
            disabled={change.isPending}
            onValueChange={(days) =>
              save({ retentionDays: capabilities.retentionDays.find((d) => String(d) === days) })
            }
            options={capabilities.retentionDays.map((days) => ({
              value: String(days),
              label: waText.retentionDays(days),
            }))}
            size="sm"
          />
          {capabilities.host && (
            <p className="text-xs text-secondary">
              {settings.retentionChosen === false
                ? waText.retentionUnsetHint()
                : waText.retentionHint()}
            </p>
          )}
        </Field>
      )}
      {capabilities.historyChoice && (
        <SwitchRow
          label={waText.botReadsHistory()}
          hint={waText.botReadsHistoryHint()}
          checked={settings.botReadsHistory === true}
          disabled={change.isPending}
          onChange={(on) => save({ botReadsHistory: on })}
        />
      )}
      {capabilities.transcription && (
        <WhatsappTranscription teamId={teamId} bot={bot} offer={capabilities.transcription} />
      )}
    </div>
  )
}
