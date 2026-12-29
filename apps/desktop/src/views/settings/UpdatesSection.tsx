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
import { withdrawnText } from '../../mexerica/desktop-updates/withdrawnText'
import { UpdateErrorDetails } from '../../mexerica/UpdateErrorDetails'
import { PRODUCT_SITE_URL } from '../../mexerica/product-urls'
import { updateErrorText } from '../../mexerica/updateErrorText'

import { SectionHeader } from './shared'
import { updateProgress } from './updateProgress'

import type { UpdaterState } from '../../types'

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
  const [version, setVersion] = useState('')
  const progress = state.kind === 'downloading' ? updateProgress(state) : null
  const installerUrl =
    state.kind === 'ready' || state.kind === 'error' ? (state.installerUrl ?? null) : null
  const [autoInstall, setAutoInstall] = useState<boolean | null>(null)
  const [autoRestartSupported, setAutoRestartSupported] = useState(true)
  const [checks, setChecks] = useState(true)
  // A restart stops Bots and tasks on this computer, so ask first, as the sidebar does.
  const [asking, setAsking] = useState(false)

  useEffect(() => {
    api
      .updaterGetAutoInstall()
      .then(({ enabled, supported, checks }) => {
        setAutoInstall(enabled)
        setAutoRestartSupported(supported !== false)
        setChecks(checks !== false)
      })
      .catch(() => null)
    api
      .appGetVersion()
      .then(setVersion)
      .catch(() => null)
    // Opening the page is a request for fresh status; main skips the check
    // while an update is downloading or ready.
    void api.updaterCheck()
  }, [])

  return (
    <div>
      <SectionHeader
        title={t('Updates')}
        description={
          checks
            ? t('Nuphos downloads updates in the background.')
            : t(
                'This app uses its own server, so it does not look for updates. Download new versions from the Mexerica site.',
              )
        }
      />
      <div className="rounded-lg border border-line-control bg-surface p-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-main">
              {t('Nuphos')} {version}
            </div>
            <p className="mt-1 min-h-[18px] text-[12px] text-tertiary" role="status">
              {statusText(state)}
            </p>
            {state.kind === 'error' && state.detail && <UpdateErrorDetails detail={state.detail} />}
          </div>
          {!checks ? (
            <Button variant="secondary" onClick={() => void api.appOpenExternal(PRODUCT_SITE_URL)}>
              {t('Download installer')}
            </Button>
          ) : state.kind === 'ready' ? (
            <div className="flex shrink-0 gap-2">
              {installerUrl && (
                <Button variant="secondary" onClick={() => void api.appOpenExternal(installerUrl)}>
                  {t('Download installer')}
                </Button>
              )}
              <Button onClick={() => setAsking(true)}>{t('Restart now')}</Button>
            </div>
          ) : (
            state.kind !== 'available' &&
            state.kind !== 'downloading' && (
              <div className="flex shrink-0 gap-2">
                {installerUrl && (
                  <Button
                    variant="secondary"
                    onClick={() => void api.appOpenExternal(installerUrl)}
                  >
                    {t('Download installer')}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  disabled={state.kind === 'checking'}
                  onClick={() => void api.updaterCheck()}
                >
                  {t('Check for updates')}
                </Button>
              </div>
            )
          )}
        </div>
        {progress && (
          <div className="mt-3">
            <div
              className="h-1.5 overflow-hidden rounded-full bg-surface-sunken"
              role="progressbar"
              aria-valuenow={progress.percent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full bg-action-primary transition-[width] duration-700"
                style={{ width: `${String(progress.percent)}%` }}
              />
            </div>
            <p className="mt-1.5 text-[12px] tabular-nums text-tertiary">
              {t('{percent}% · {done} of {total} · {speed}/s', progress)}
            </p>
          </div>
        )}
      </div>
      {checks && autoInstall !== null && !autoRestartSupported && (
        <p className="mt-3 text-xs text-secondary">
          {t('Restart manually to install updates on this computer.')}
        </p>
      )}
      {checks && autoInstall !== null && autoRestartSupported && (
        <label className="mt-3 flex items-start justify-between gap-3 rounded-lg border border-line-control bg-surface p-4">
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
            checked={autoInstall}
            onChange={(enabled) => {
              api
                .updaterSetAutoInstall(enabled)
                .then((next) => setAutoInstall(next.enabled))
                .catch((err: unknown) =>
                  toast.apiError(t('Could not change automatic updates'), err),
                )
            }}
          />
        </label>
      )}
      {state.kind === 'ready' && (
        <ConfirmDialog
          open={asking}
          title={t('Update ready')}
          description={t(
            'Restart to finish installing Nuphos {version}. Bots and tasks on this computer stop, so replies still running there are cut off.',
            { version: state.version },
          )}
          confirmLabel={t('Restart now')}
          cancelLabel={t('Later|desktop update')}
          icon={<ArrowDown className="h-4 w-4" strokeWidth={2} />}
          onConfirm={() => void api.updaterInstall()}
          onClose={() => setAsking(false)}
        />
      )}
    </div>
  )
}
