import { useEffect, useState } from 'react'

import {
  acceleratorFromKeys,
  acceleratorToCombo,
} from '../../../../../packages/personal-areas/src/global-dictation'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { comboText, isMac } from '../../lib/platform'

import { SettingsCard, SettingsRow } from './SettingsCard'

import type { KeyboardEvent } from 'react'

type ShortcutState = { enabled: boolean; shortcut: string }

/** Settings of one system-wide shortcut: its switch and its keys. The main process saves both. */
export function GlobalShortcutCard({
  initial,
  read,
  configure,
  onOff,
  title,
  description,
  footer,
  label,
  offDescription,
}: {
  initial: ShortcutState
  read: (() => Promise<ShortcutState>) | undefined
  configure:
    | ((patch: ShortcutState) => Promise<{ ok: boolean; error?: string; state: ShortcutState }>)
    | undefined
  onOff: () => void
  title: string
  description: string
  footer: string
  label: string
  offDescription: string
}) {
  const [{ enabled, shortcut }, setState] = useState(initial)
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!read) return
    let active = true

    void read().then((state) => {
      if (active) setState(state)
    })

    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!configure) return null

  const applyConfig = async (nextEnabled: boolean, nextShortcut: string) => {
    setError(null)
    setBusy(true)
    try {
      const result = await configure({ enabled: nextEnabled, shortcut: nextShortcut })

      if (!result.state.enabled) onOff()
      setState(result.state)
      if (!result.ok) setError(result.error ?? t('Could not register that shortcut.'))
    } finally {
      setBusy(false)
    }
  }

  const captureShortcut = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!recording) return
    event.preventDefault()
    if (event.key === 'Escape') {
      setRecording(false)

      return
    }
    const next = acceleratorFromKeys(event, isMac)

    if (!next) return
    setRecording(false)
    void applyConfig(enabled, next)
  }

  const keys = comboText(acceleratorToCombo(shortcut))

  return (
    <SettingsCard title={title} description={description} footer={footer}>
      <SettingsRow
        label={label}
        description={
          enabled ? t('On. Turn it off if another app needs this shortcut.') : offDescription
        }
        control={
          <Switch
            checked={enabled}
            disabled={busy}
            label={label}
            onChange={(next) => void applyConfig(next, shortcut)}
          />
        }
      />
      <SettingsRow
        label={t('Shortcut')}
        description={recording ? t('Press the new keys. Esc cancels.') : undefined}
        control={
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            aria-label={t('Change shortcut, now {shortcut}', { shortcut: keys })}
            aria-pressed={recording}
            className="min-w-[112px] tabular-nums"
            onClick={() => setRecording((value) => !value)}
            onKeyDown={captureShortcut}
            onBlur={() => setRecording(false)}
          >
            {recording ? t('Press keys…') : keys}
          </Button>
        }
      >
        {error && (
          <p role="alert" className="text-[12px] text-status-danger">
            {error}
          </p>
        )}
      </SettingsRow>
    </SettingsCard>
  )
}
