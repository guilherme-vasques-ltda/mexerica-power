import { useEffect, useState } from 'react'

import { api } from '../../api'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

/** Whether local terminals open their web links in the conversation's browser. */
export function TerminalLinksSetting() {
  const [setting, setSetting] = useState<{ enabled: boolean; supported: boolean } | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const next = await api.mexericaTerminalLinksGet()

        if (!cancelled) setSetting(next)
      } catch {
        if (!cancelled) setSetting(null)
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [])

  if (!setting?.supported) return null

  const save = async (next: boolean) => {
    setSaving(true)
    try {
      setSetting(await api.mexericaTerminalLinksSet(next))
    } catch (err) {
      toast.apiError(t('Could not save the terminal link setting'), err)
    } finally {
      setSaving(false)
    }
  }

  const title = t('Open terminal links in the conversation')

  return (
    <label className="flex items-start justify-between gap-4 rounded-lg border border-line-control/70 bg-surface px-4 py-3.5">
      <div className="min-w-0">
        <div className="text-[13px] text-main">{title}</div>
        <p className="mt-0.5 text-[12px] text-tertiary">
          {t(
            "When a command in a terminal on this computer opens a web page, it shows up as a tab in the conversation's browser, starting with the next terminal you open.",
          )}
        </p>
      </div>
      <Switch
        checked={setting.enabled}
        label={title}
        disabled={saving}
        onChange={(next) => void save(next)}
      />
    </label>
  )
}
