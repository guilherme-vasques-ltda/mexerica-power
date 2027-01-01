// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { api } from '../../api'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { BroadcastModeSetting } from '../../mexerica/broadcast-mode/BroadcastModeSetting'
import { UsageDataSetting } from '../../mexerica/usage-data/UsageDataSetting'

import { SectionHeader } from './shared'

export function PrivacySection() {
  const [send, setSend] = useState(() => api.sendDiagnostics())
  const [saving, setSaving] = useState(false)

  const save = async (next: boolean) => {
    setSaving(true)
    try {
      setSend(await api.setSendDiagnostics(next))
    } catch (err) {
      toast.apiError(t('Could not save privacy settings'), err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <SectionHeader
        title={t('Privacy')}
        description={t('Choose what this computer shares with Nuphos.')}
      />
      <UsageDataSetting />
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-[13px] font-medium text-main">{t('Send crash reports')}</div>
          <p className="mt-1 text-[12px] text-tertiary">
            {t(
              'Off by default. If the app crashes, it sends our server the app version, system details and a snapshot of its memory. That snapshot can contain environment variables from the terminal that opened the app, API keys, session tokens and fragments of conversations or on-screen content. The server discards the snapshot and keeps only the version, the system, the part that crashed and the size, for 7 days. For up to one day it also keeps scrambled codes of this computer and its connection, only to limit repeats. Turning this on takes effect after a restart. Saved on this computer only.',
            )}
          </p>
        </div>
        <Switch
          label={t('Send crash reports')}
          checked={send}
          disabled={saving}
          onChange={(next) => void save(next)}
        />
      </div>
      <BroadcastModeSetting />
    </div>
  )
}
