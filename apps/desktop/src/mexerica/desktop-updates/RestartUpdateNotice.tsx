import { CircleAlert, CircleArrowDown } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'

import { api } from '../../api'
import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useUpdaterState } from '../../components/useReadyUpdate'
import { t } from '../../i18n'

import { withdrawnText } from './withdrawnText'

const KEY = 'mexerica.desktop-update.dismissed-version'
let dismissed = readLocalStorage(KEY)
const listeners = new Set<() => void>()

function dismiss(notice: string | null) {
  dismissed = notice
  for (const listener of listeners) listener()
}

function putAway(notice: string) {
  dismiss(notice)
  writeLocalStorage(KEY, notice)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) dismiss(event.newValue)
  }

  window.addEventListener('storage', onStorage)

  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function RestartUpdateNotice() {
  const state = useUpdaterState()
  const later = useSyncExternalStore(subscribe, () => dismissed)

  if (state.kind === 'withdrawn')
    return later === `withdrawn ${state.version}` ? null : <Withdrawn version={state.version} />
  if (state.kind !== 'ready' || state.installerUrl || state.version === later) return null

  return <RestartActions key={state.version} version={state.version} />
}

function Withdrawn({ version }: { version: string }) {
  return (
    <div className="titlebar-no-drag flex flex-wrap items-center gap-x-3 gap-y-2 bg-surface-muted px-3 py-2">
      <div role="status" className="flex min-w-0 flex-1 items-center gap-2 text-sm text-main">
        <CircleAlert aria-hidden className="size-4 shrink-0 text-status-danger" />
        <span>{withdrawnText(version)}</span>
      </div>
      <Button
        className="ms-auto"
        variant="ghost"
        size="sm"
        onClick={() => putAway(`withdrawn ${version}`)}
      >
        {t('OK')}
      </Button>
    </div>
  )
}

function RestartActions({ version }: { version: string }) {
  const [restarting, setRestarting] = useState(false)

  return (
    <div className="titlebar-no-drag flex flex-wrap items-center gap-x-3 gap-y-2 bg-surface-muted px-3 py-2">
      <div role="status" className="flex min-w-0 flex-1 items-center gap-2 text-sm text-main">
        <CircleArrowDown aria-hidden className="size-4 shrink-0 text-action-primary" />
        <span className="flex min-w-0 flex-wrap gap-x-3">
          <span>{t('Update ready — version {version}', { version })}</span>
          <span className="text-secondary">
            {t('Restarting now stops work running on this computer.')}
          </span>
        </span>
      </div>
      <div className="ms-auto flex shrink-0 items-center gap-1">
        <Button variant="ghost" size="sm" disabled={restarting} onClick={() => putAway(version)}>
          {t('Later|desktop update')}
        </Button>
        <Button
          size="sm"
          disabled={restarting}
          onClick={() => {
            setRestarting(true)
            void api
              .updaterInstall()
              .catch((err: unknown) => {
                toast.apiError(t('Update failed'), err, { fallback: t('Try again.') })
              })
              .finally(() => setRestarting(false))
          }}
        >
          {t('Restart now')}
        </Button>
      </div>
    </div>
  )
}
