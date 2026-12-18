// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { MousePointerClick, ShieldAlert } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { api } from '../../api'
import { AppAlertDialog } from '../../components/ui/alert-dialog'
import { RailButton } from './RailButton'

import { resolveSkybergaPreloadApi } from '../skyberga/preload-adapter.ts'
import { railText } from '../skyberga/rail-copy.ts'
import {
  NOTICE_PERMISSION,
  NOTICE_TEXT,
  SCREEN_SEEN_KEY,
  railNotice,
} from '../skyberga/rail-toggle.ts'

import type { SkybergaSettingsBridge } from '../skyberga/bridge.ts'
import type { MacGrants, RailNotice } from '../skyberga/rail-toggle.ts'

type Grants = {
  read: () => Promise<MacGrants>
  ask: (permission: 'screen' | 'accessibility') => Promise<void>
}

const macGrants: Grants = {
  read: () => api.appMacPermissions(),
  ask: (permission) => api.appAskMacPermission(permission),
}

function screenSeen(grants: MacGrants): boolean {
  try {
    if (grants?.screen) localStorage.setItem(SCREEN_SEEN_KEY, '1')

    return localStorage.getItem(SCREEN_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * The main Skyberga switch on the app rail: the same one as in Settings › Skyberga. Turning it
 * on checks the macOS grants Skyberga needs and, when one is missing, says which and opens it.
 */
export function SkybergaRailToggle({
  bridge = resolveSkybergaPreloadApi()?.settings ?? null,
  grants = macGrants,
}: {
  bridge?: Pick<SkybergaSettingsBridge, 'load' | 'update'> | null
  grants?: Grants
}) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [notice, setNotice] = useState<RailNotice | null>(null)

  const refresh = useCallback(() => {
    if (!bridge) return
    bridge.load().then(
      (settings) => setEnabled(settings.enabled),
      () => setEnabled((now) => now),
    )
  }, [bridge])

  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)

    return () => window.removeEventListener('focus', refresh)
  }, [refresh])

  if (!bridge || enabled === null) return null

  async function toggle() {
    if (!bridge || busy) return
    setBusy(true)
    setFailed(false)
    try {
      const next = await bridge.update({ enabled: !enabled })

      setEnabled(next.enabled)
      if (next.enabled) {
        const read = await grants.read().catch(() => null)

        setNotice(railNotice(read, screenSeen(read)))
      }
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const label = failed
    ? railText('Skyberga could not be switched. Try again.')
    : railText(enabled ? 'Skyberga: on' : 'Skyberga: off')

  return (
    <>
      <RailButton
        label={label}
        data-skyberga-rail={enabled ? 'on' : 'off'}
        aria-pressed={enabled}
        aria-busy={busy || undefined}
        className={clsx(!enabled && 'opacity-55')}
        icon={
          <MousePointerClick
            strokeWidth={1.8}
            aria-hidden
            className={clsx(enabled && 'text-primary')}
          />
        }
        badge={
          enabled ? (
            <span
              aria-hidden
              className="absolute right-1.5 top-1.5 size-2 rounded-full bg-status-success ring-2 ring-[var(--color-appBg)]"
            />
          ) : undefined
        }
        onClick={() => void toggle()}
      />
      <AppAlertDialog
        open={notice !== null}
        title={railText('Skyberga needs a permission on this Mac')}
        description={notice ? railText(NOTICE_TEXT[notice]) : ''}
        icon={<ShieldAlert className="h-4 w-4" strokeWidth={2} />}
        confirmLabel={railText('Open System Settings')}
        cancelLabel={railText('Not now')}
        onConfirm={() => (notice ? grants.ask(NOTICE_PERMISSION[notice]) : undefined)}
        onClose={() => setNotice(null)}
      />
    </>
  )
}
