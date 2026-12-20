// Mexerica (MEP-1241): how free the person's own Bots are on this computer. The switches live
// here and change only from this computer's own window.
import { useEffect, useState } from 'react'

import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { ComputerPreferences } from '../../../shared/mexerica/computer-use'

type Row = { key: keyof ComputerPreferences; title: string; body: string }

export function ComputerFreedomCard() {
  const [preferences, setPreferences] = useState<ComputerPreferences | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let live = true

    window.api.mexericaComputerPreferences().then(
      (next) => {
        if (live) setPreferences(next)
      },
      () => {},
    )

    return () => {
      live = false
    }
  }, [])

  if (!preferences) return null

  async function change(key: keyof ComputerPreferences, next: boolean) {
    setSaving(true)
    try {
      setPreferences(await window.api.mexericaSetComputerPreferences({ [key]: next }))
    } catch (err) {
      toast.apiError(t('Could not change computer access'), err)
    } finally {
      setSaving(false)
    }
  }

  const rows: Row[] = [
    {
      key: 'avoidBrowsers',
      title: t('Keep bots out of browsers'),
      body: t(
        'Bots do not read or type in web browsers on this computer. Password and card fields stay off limits either way.',
      ),
    },
    {
      key: 'askEachApp',
      title: t('Ask before each app'),
      body: t(
        'Your own bots ask in the chat before they use each app. Guests, other people’s bots and automatic tasks always ask.',
      ),
    },
    {
      key: 'phoneResume',
      title: t('Resume from your phone'),
      body: t('After a pause, you can resume the bots on this computer from your phone too.'),
    },
  ]

  return (
    <div className="space-y-4 rounded-lg border border-line-control/70 bg-surface px-4 py-3.5">
      <div className="text-[13px] text-main">{t('How free your bots are here')}</div>
      {rows.map((row) => (
        <div key={row.key} className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[13px] text-main">{row.title}</div>
            <p className="mt-0.5 text-[12px] text-tertiary">{row.body}</p>
          </div>
          <Switch
            checked={preferences[row.key]}
            disabled={saving}
            label={row.title}
            onChange={(next) => void change(row.key, next)}
          />
        </div>
      ))}
    </div>
  )
}
