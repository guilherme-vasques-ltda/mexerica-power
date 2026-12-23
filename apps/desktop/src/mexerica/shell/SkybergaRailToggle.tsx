// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { MousePointerClick } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { RailButton } from './RailButton'

import { useGrantNotice } from './GrantNotice'
import { resolveSkybergaPreloadApi } from '../skyberga/preload-adapter.ts'
import { railText } from '../skyberga/rail-copy.ts'

import type { SkybergaSettingsBridge } from '../skyberga/bridge.ts'
import type { Grants } from './GrantNotice'

/**
 * The main Skyberga switch on the app rail: the same one as in Settings › Skyberga. Turning it
 * on checks the macOS grants Skyberga needs and, when one is missing, says which and opens it.
 */
export function SkybergaRailToggle({
  bridge = resolveSkybergaPreloadApi()?.settings ?? null,
  grants,
}: {
  bridge?: Pick<SkybergaSettingsBridge, 'load' | 'update'> | null
  grants?: Grants
}) {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const permission = useGrantNotice(grants)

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
      if (next.enabled) await permission.check()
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
      {permission.dialog}
    </>
  )
}
