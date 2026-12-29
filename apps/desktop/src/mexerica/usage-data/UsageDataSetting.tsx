import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { UsageDataList } from './UsageDataList'

import type { UsageDataState } from '../../../shared/mexerica/usage-data'

/** Shown only where there is somewhere to send usage data to. */
export function UsageDataSetting() {
  const [state, setState] = useState<UsageDataState | null>(null)
  const [saving, setSaving] = useState(false)
  const [listing, setListing] = useState(false)

  useEffect(() => {
    window.api
      .usageDataState()
      .then(setState)
      .catch(() => {})
  }, [])

  if (!state?.available) return null

  const save = async (send: boolean) => {
    setSaving(true)
    try {
      setState(await window.api.usageDataSet(send))
    } catch (err) {
      toast.apiError(t('Could not save privacy settings'), err, { fallback: t('Try again.') })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mb-6 flex items-start justify-between gap-4 border-b border-line-control/60 pb-6">
      <div>
        <div className="text-[13px] font-medium text-main">{t('Send usage data')}</div>
        <p className="mt-1 text-[12px] text-tertiary">
          {t(
            'Off by default. Only numbers and kinds of screen and error, without your account, your team or anything you write. Turning it off stops it right away. Saved only on this computer, for this account.',
          )}
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="-ms-2.5 mt-1 text-action-primary"
          onClick={() => setListing(true)}
        >
          {t('See everything that is sent')}
        </Button>
      </div>
      <Switch
        label={t('Send usage data')}
        checked={state.send}
        disabled={saving}
        onChange={(next) => void save(next)}
      />
      <UsageDataList open={listing} onClose={() => setListing(false)} />
    </div>
  )
}
