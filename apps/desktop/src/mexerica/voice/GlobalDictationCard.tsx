import { Copy } from 'lucide-react'
import { useEffect, useState } from 'react'

import {
  acceleratorFromKeys,
  acceleratorToCombo,
  DEFAULT_GLOBAL_DICTATION_ENABLED,
  DEFAULT_GLOBAL_DICTATION_SHORTCUT,
} from '../../../../../packages/personal-areas/src/global-dictation'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { comboText, isMac } from '../../lib/platform'

import { globalDictation } from './globalDictationSession'
import { SettingsCard, SettingsRow } from './SettingsCard'

import type { KeyboardEvent } from 'react'

/**
 * Settings for the system-wide dictation shortcut. On by default; the main process saves the
 * choice and registers the shortcut at launch. Every dictation lands on the clipboard.
 */
export function GlobalDictationCard() {
  const [enabled, setEnabled] = useState(DEFAULT_GLOBAL_DICTATION_ENABLED)
  const [shortcut, setShortcut] = useState(DEFAULT_GLOBAL_DICTATION_SHORTCUT)
  const [lastText, setLastText] = useState('')
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!window.api?.globalDictationGetState) return
    let active = true

    void window.api.globalDictationGetState().then((state) => {
      if (!active) return
      setEnabled(state.enabled)
      setShortcut(state.shortcut || DEFAULT_GLOBAL_DICTATION_SHORTCUT)
      setLastText(state.lastTranscript ?? '')
    })

    return () => {
      active = false
    }
  }, [])

  if (typeof window === 'undefined' || !window.api?.globalDictationConfigure) return null

  const applyConfig = async (nextEnabled: boolean, nextShortcut: string) => {
    if (!window.api?.globalDictationConfigure) return
    setError(null)
    setBusy(true)
    try {
      const result = await window.api.globalDictationConfigure({
        enabled: nextEnabled,
        shortcut: nextShortcut,
      })

      if (!result.state.enabled) globalDictation.cancel()
      setEnabled(result.state.enabled)
      setShortcut(result.state.shortcut)
      setLastText(result.state.lastTranscript ?? '')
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

  const copyLast = async () => {
    if (!window.api?.globalDictationCopyLast) return
    const result = await window.api.globalDictationCopyLast()

    if (result.ok) toast.success(t('Copied'), t('Last dictation copied to clipboard.'))
    else toast.error(t('Could not copy'), t('Select and copy the text manually.'))
  }

  const label = comboText(acceleratorToCombo(shortcut))

  return (
    <SettingsCard
      title={t('Dictate in other apps')}
      description={t(
        'Press the shortcut in any app, speak, and press it again. The text goes to your clipboard, ready to paste.',
      )}
      footer={t('Up to 5 minutes per dictation. Pauses while a meeting is being recorded.')}
    >
      <SettingsRow
        label={t('Dictation shortcut')}
        description={
          enabled
            ? t('On. Turn it off if another app needs this shortcut.')
            : t('Off. The microphone button inside the app still works.')
        }
        control={
          <Switch
            checked={enabled}
            disabled={busy}
            label={t('Dictation shortcut')}
            onChange={(next) => void applyConfig(next, shortcut)}
          />
        }
      />
      <SettingsRow
        label={t('Shortcut')}
        description={recording ? t('Press the new keys. Esc cancels.') : undefined}
        control={
          <button
            type="button"
            disabled={busy}
            aria-label={t('Change shortcut, now {shortcut}', { shortcut: label })}
            aria-pressed={recording}
            className="h-8 min-w-[112px] rounded-lg border border-line-control bg-surface px-3 font-mono text-[12px] text-main outline-none focus-visible:border-line-focus disabled:opacity-50"
            onClick={() => setRecording((value) => !value)}
            onKeyDown={captureShortcut}
            onBlur={() => setRecording(false)}
          >
            {recording ? t('Press keys…') : label}
          </button>
        }
      >
        {error && (
          <p role="alert" className="text-[12px] text-status-danger">
            {error}
          </p>
        )}
      </SettingsRow>
      <SettingsRow
        label={t('Last dictation')}
        description={lastText ? lastText.slice(0, 120) : t('Nothing dictated yet.')}
        control={
          <Button
            size="sm"
            variant="secondary"
            disabled={!lastText}
            onClick={() => void copyLast()}
          >
            <Copy className="size-3.5" aria-hidden />
            {t('Copy')}
          </Button>
        }
      />
    </SettingsCard>
  )
}
