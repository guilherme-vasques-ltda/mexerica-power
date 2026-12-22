import { useState } from 'react'

import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { useTerminalKey } from './useTerminalKey'

/** The answer to the terminal key question, changed at any time. */
export function TerminalKeySetting() {
  const { state, choose } = useTerminalKey()
  const [saving, setSaving] = useState(false)

  if (!state || (!state.choice && state.found.length === 0)) return null

  const save = async (allow: boolean) => {
    setSaving(true)
    try {
      await choose(allow)
    } catch (err) {
      toast.apiError(t('Could not save the terminal key setting'), err)
    } finally {
      setSaving(false)
    }
  }
  const title = t('Use the AI key from your terminal')

  return (
    <label className="flex items-start justify-between gap-4 rounded-lg border border-line-control/70 bg-surface px-4 py-3.5">
      <div className="min-w-0">
        <div className="text-[13px] text-main">{title}</div>
        <p className="mt-0.5 text-[12px] text-tertiary">
          {t(
            'Claude Code, Codex and Pi use it on your own messages and automations when nothing is connected for them in the app. The cost goes to your account with that AI.',
          )}
        </p>
      </div>
      <Switch
        checked={state.choice === 'allow'}
        label={title}
        disabled={saving}
        onChange={(next) => void save(next)}
      />
    </label>
  )
}
