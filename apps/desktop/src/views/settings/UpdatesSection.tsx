// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ArrowDown } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { useUpdaterState } from '../../components/useReadyUpdate'
import { t } from '../../i18n'
import { useAboutVersion } from '../../mexerica/about/useAboutVersion'
import { withdrawnText } from '../../mexerica/desktop-updates/withdrawnText'
import { UpdateErrorDetails } from '../../mexerica/UpdateErrorDetails'
import { PRODUCT_SITE_URL } from '../../mexerica/product-urls'
import { updateErrorText } from '../../mexerica/updateErrorText'

import { LoadFailed } from './shared'
import { updateProgress } from './updateProgress'

import type { UpdaterState } from '../../types'

type UpdatePreferences = Awaited<ReturnType<typeof api.updaterGetAutoInstall>>

function checkForUpdates() {
  void api.updaterCheck().catch((err: unknown) => {
    toast.apiError(t('Update failed'), err, { fallback: t('Try again.') })
  })
}

function statusText(state: UpdaterState): string {
  switch (state.kind) {
    case 'idle':
      return ''
    case 'checking':
      return t('Checking for updates…')
    case 'up-to-date':
      return t("You're up to date.")
    case 'available':
      return t('Update available')
    case 'downloading':
      return t('Downloading Nuphos {version}…', { version: state.version })
    case 'ready':
      return state.installerUrl
        ? t(
            "Nuphos {version} didn't install last time. Restart to try again, or download the installer.",
            {
              version: state.version,
            },
          )
        : t('Nuphos {version} is ready. Restart to finish updating.', { version: state.version })
    case 'withdrawn':
      return withdrawnText(state.version)
    case 'error':
      return updateErrorText(state)
  }
}

export function UpdatesSection() {
  const state = useUpdaterState()
  const version = useAboutVersion()
  const progress = state.kind === 'downloading' ? updateProgress(state) : null
  const installerUrl =
    state.kind === 'ready' || state.kind === 'error' ? (state.installerUrl ?? null) : null
  const [preferences, setPreferences] = useState<UpdatePreferences | null>()
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [askedVersion, setAskedVersion] = useState<string | null>(null)
  const checks = Boolean(preferences && preferences.checks !== false)
  const status = checks ? statusText(state) : ''
  const readyVersion = checks && state.kind === 'ready' ? state.version : null

  if (askedVersion && askedVersion !== readyVersion) setAskedVersion(null)

  useEffect(() => {
    let active = true

    void api
      .updaterGetAutoInstall()
      .then((next) => {
        if (!active) return
        setPreferences(next)
        if (next.checks !== false) checkForUpdates()
      })
      .catch(() => {
        if (active) setPreferences(null)
      })

    return () => {
      active = false
    }
  }, [attempt])

  return (
    <div className="flex flex-col gap-4">
      {preferences && (
        <p className="text-secondary">
          {checks
            ? t('Nuphos downloads updates in the background.')
            : t(
                'This app uses its own server, so it does not look for updates. Download new versions from the Mexerica site.',
              )}
        </p>
      )}
      <div className="rounded-lg border border-line-control bg-surface p-4">
        <p className="text-[13px] font-medium text-main">
          {version.status === 'ready' ? (
            <>
              {t('Nuphos')} <bdi className="select-text tabular-nums">{version.version}</bdi>
            </>
          ) : version.status === 'loading' ? (
            t('Loading version…')
          ) : (
            t('Version unavailable')
          )}
        </p>
        <div className="mt-1 empty:hidden text-[12px] text-tertiary" role="status">
          {preferences === undefined ? t('Loading…') : status}
        </div>
        {preferences === null && (
          <LoadFailed
            message={t('Could not load this setting.')}
            onRetry={() => {
              setPreferences(undefined)
              setAttempt((last) => last + 1)
            }}
          />
        )}
        {checks && state.kind === 'error' && state.detail && (
          <UpdateErrorDetails detail={state.detail} />
        )}
        {checks && progress && (
          <div className="mt-3">
            <div
              className="h-1.5 overflow-hidden rounded-full bg-surface-sunken"
              role="progressbar"
              aria-label={status}
              aria-valuenow={progress.percent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full bg-action-primary transition-[width] duration-700 motion-reduce:transition-none"
                style={{ width: `${String(progress.percent)}%` }}
              />
            </div>
            <p className="mt-1.5 text-[12px] tabular-nums text-tertiary">
              {t('{percent}% · {done} of {total} · {speed}/s', progress)}
            </p>
          </div>
        )}
        {preferences &&
          (!checks || (state.kind !== 'available' && state.kind !== 'downloading')) && (
            <div className="mt-3 flex flex-wrap gap-2">
              {(!checks || installerUrl) && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-auto min-h-8 whitespace-normal py-1.5 text-start"
                  onClick={() =>
                    void api.appOpenExternal((checks && installerUrl) || PRODUCT_SITE_URL)
                  }
                >
                  {t('Download installer')}
                </Button>
              )}
              {readyVersion ? (
                <Button
                  size="sm"
                  className="h-auto min-h-8 whitespace-normal py-1.5 text-start"
                  onClick={() => setAskedVersion(readyVersion)}
                >
                  {t('Restart now')}
                </Button>
              ) : (
                checks && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-auto min-h-8 whitespace-normal py-1.5 text-start"
                    disabled={state.kind === 'checking'}
                    onClick={checkForUpdates}
                  >
                    {t('Check for updates')}
                  </Button>
                )
              )}
            </div>
          )}
      </div>
      {checks && preferences?.supported === false && (
        <p className="text-xs text-secondary">
          {t('Restart manually to install updates on this computer.')}
        </p>
      )}
      {checks && preferences && preferences.supported !== false && (
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[13px] font-medium text-main">
              {t('Install updates automatically')}
            </div>
            <p className="mt-1 text-[12px] text-tertiary">
              {t(
                'Restart after 10 minutes away, only if no work is running and the update is still approved.',
              )}
            </p>
          </div>
          <Switch
            label={t('Install updates automatically')}
            checked={preferences.enabled}
            saving={saving}
            onChange={(enabled) => {
              setSaving(true)
              void api
                .updaterSetAutoInstall(enabled)
                .then((next) => setPreferences({ ...preferences, enabled: next.enabled }))
                .catch((err: unknown) =>
                  toast.apiError(t('Could not change automatic updates'), err),
                )
                .finally(() => setSaving(false))
            }}
          />
        </div>
      )}
      {readyVersion && (
        <ConfirmDialog
          open={askedVersion === readyVersion}
          title={t('Update ready')}
          description={t(
            'Restart to finish installing Nuphos {version}. Bots and tasks on this computer stop, so replies still running there are cut off.',
            { version: readyVersion },
          )}
          confirmLabel={t('Restart now')}
          cancelLabel={t('Later|desktop update')}
          icon={<ArrowDown className="h-4 w-4" strokeWidth={2} />}
          onConfirm={() => api.updaterInstall()}
          onClose={() => setAskedVersion(null)}
        />
      )}
    </div>
  )
}
