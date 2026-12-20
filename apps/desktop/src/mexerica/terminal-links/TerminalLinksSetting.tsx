import { useEffect, useState } from 'react'

import { api } from '../../api'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

/** Whether local terminals open their web links in the conversation's browser. */
export function TerminalLinksSetting() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const next = await api.mexericaTerminalLinksGet()

        if (!cancelled) setEnabled(next.enabled)
      } catch {
        if (!cancelled) setEnabled(null)
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [])

  if (enabled === null) return null

  const save = async (next: boolean) => {
    setSaving(true)
    try {
      setEnabled((await api.mexericaTerminalLinksSet(next)).enabled)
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
            "When a command in a terminal on this computer opens a web page, it opens as a tab in the conversation's browser. Applies to terminals you open after changing this.",
          )}
        </p>
      </div>
      <Switch
        checked={enabled}
        label={title}
        disabled={saving}
        onChange={(next) => void save(next)}
      />
    </label>
  )
}
