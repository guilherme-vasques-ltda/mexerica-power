import { Copy } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import {
  DEFAULT_GLOBAL_DICTATION_SHORTCUT,
  isValidShortcut,
} from '../../../../../packages/personal-areas/src/global-dictation'
import { SettingsCard } from './SettingsCard'

const TEAM_KEY = 'mexerica.globalDictation.teamId'

/**
 * Settings card for OS-level global dictation shortcut. Connects directly to Electron main
 * `globalShortcut` registration (default off), validates shortcuts before applying, and
 * copies every completed dictation straight to the clipboard so nothing is ever lost.
 */
export function GlobalDictationCard({ teamId }: { teamId?: string }) {
  const [enabled, setEnabled] = useState(false)
  const [shortcut, setShortcut] = useState(DEFAULT_GLOBAL_DICTATION_SHORTCUT)
  const [lastText, setLastText] = useState('')
  const [shortcutError, setShortcutError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!teamId) return
    try {
      window.localStorage.setItem(TEAM_KEY, teamId)
    } catch {
      // ignore storage errors
    }
  }, [teamId])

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

  // Hide on web builds without Electron globalShortcut IPC.
  if (typeof window === 'undefined' || !window.api?.globalDictationConfigure) return null

  const applyConfig = async (nextEnabled: boolean, nextShortcut: string) => {
    if (!window.api?.globalDictationConfigure) return
    if (nextEnabled && !isValidShortcut(nextShortcut)) {
      setShortcutError(t('Use modifiers plus a key, e.g. CommandOrControl+Shift+D.'))

      return
    }
    setShortcutError(null)
    setBusy(true)
    try {
      const result = await window.api.globalDictationConfigure({
        enabled: nextEnabled,
        shortcut: nextShortcut.trim() || DEFAULT_GLOBAL_DICTATION_SHORTCUT,
      })

      setEnabled(result.state.enabled)
      setShortcut(result.state.shortcut)
      setLastText(result.state.lastTranscript ?? '')
      if (!result.ok) {
        const message = result.error ?? t('Could not register that shortcut.')

        setShortcutError(message)
        toast.error(t('Shortcut unavailable'), message)

        return
      }
      toast.info(
        nextEnabled ? t('Global dictation enabled') : t('Global dictation disabled'),
        nextEnabled
          ? t('Press {shortcut} in any app to record and copy to clipboard.', {
              shortcut: result.state.shortcut,
            })
          : t('In-app microphone dictation keeps working normally.'),
      )
    } finally {
      setBusy(false)
    }
  }

  const copyLast = async () => {
    if (!window.api?.globalDictationCopyLast) return
    const result = await window.api.globalDictationCopyLast()

    if (result.ok) {
      toast.success(t('Copied'), t('Last dictation copied to clipboard.'))
    } else {
      toast.error(t('Could not copy'), t('Select and copy the text manually.'))
    }
  }

  return (
    <SettingsCard
      title={t('Dictate in other apps')}
      description={t(
        'Use a global keyboard shortcut to record from any app. The transcript is copied straight to your clipboard so you can paste it where your cursor is.',
      )}
    >
      <div className="space-y-3 px-4 py-3 text-[13px]">
        <div className="flex items-center justify-between gap-3">
          <span className="text-main">{t('Enable global dictation')}</span>
          <Switch
            checked={enabled}
            disabled={busy}
            label={t('Enable global dictation')}
            onChange={(next) => void applyConfig(next, shortcut)}
          />
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="block space-y-1">
            <span className="text-[12px] text-secondary">{t('Keyboard shortcut')}</span>
            <input
              type="text"
              className="h-9 w-full max-w-[260px] rounded-lg border border-main bg-surface px-3 text-[13px] text-main outline-none focus:border-line-focus"
              value={shortcut}
              disabled={busy}
              onChange={(event) => {
                setShortcut(event.target.value)
                setShortcutError(null)
              }}
            />
          </label>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || !shortcut.trim()}
            onClick={() => void applyConfig(enabled, shortcut)}
          >
            {t('Save shortcut')}
          </Button>
        </div>
        {shortcutError && <p className="text-[12px] text-status-danger">{shortcutError}</p>}
        <p className="text-[12px] text-tertiary">
          {t(
            'Safety limit: 5 minutes per dictation. Pauses automatically while recording a meeting.',
          )}
        </p>
        <div className="flex items-center gap-2 pt-1">
          <Button
            size="sm"
            variant="secondary"
            disabled={!lastText}
            onClick={() => void copyLast()}
          >
            <Copy className="size-3.5" aria-hidden />
            {t('Copy last dictation')}
          </Button>
        </div>
      </div>
    </SettingsCard>
  )
}
