import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'
import { resolveSkybergaPreloadApi } from './preload-adapter.ts'
import { SkybergaSettings } from './SkybergaSettings'
import { SkybergaUnavailable } from './SkybergaUnavailable'

import type { SkybergaSettingsBridge, SkybergaSettingsState } from './bridge.ts'
import type { SkybergaPreloadApi } from './preload-adapter.ts'

type Load =
  | { of: number; status: 'loaded'; settings: SkybergaSettingsState }
  | { of: number; status: 'failed' }

/** The shape of the page while main is asked: nothing to read yet, nothing to press. */
function Skeleton() {
  return (
    <div role="status" aria-busy className="max-w-[760px] space-y-4 font-sans">
      <span className="sr-only">{sky('Loading…')}</span>
      {['h-[52px] w-2/3', 'h-[148px]', 'h-[172px]', 'h-[196px]'].map((size) => (
        <div
          key={size}
          aria-hidden
          className={`animate-pulse rounded-xl bg-surface-muted motion-reduce:animate-none ${size}`}
        />
      ))}
    </div>
  )
}

function Settings({
  bridge,
  saved,
  notes,
}: { bridge: SkybergaSettingsBridge } & Pick<SkybergaPreloadApi, 'saved' | 'notes'>) {
  const [attempt, setAttempt] = useState(0)
  const [load, setLoad] = useState<Load | null>(null)

  useEffect(() => {
    let live = true

    bridge.load().then(
      (settings) => live && setLoad({ of: attempt, status: 'loaded', settings }),
      () => live && setLoad({ of: attempt, status: 'failed' }),
    )

    return () => {
      live = false
    }
  }, [bridge, attempt])

  // An answer counts only for the attempt that asked for it.
  const current = load?.of === attempt ? load : null

  if (!current) return <Skeleton />
  if (current.status === 'failed')
    return (
      <div role="alert" className="max-w-[760px] space-y-2 font-sans">
        <p className="text-[13px] font-semibold text-status-danger">
          {sky('I could not load these settings.')}
        </p>
        <p className="text-[12.5px] text-secondary">{sky('Nothing was changed.')}</p>
        <Button size="sm" variant="secondary" onClick={() => setAttempt(attempt + 1)}>
          {sky('Try again')}
        </Button>
      </div>
    )

  // Everything on the page is what main answered: its switches, its apps, its source.
  return (
    <SkybergaSettings
      key={attempt}
      bridge={bridge}
      saved={saved}
      notes={notes}
      initial={current.settings}
    />
  )
}

/**
 * The Skyberga section of Settings as the app runs it: on the preload API. Without the API it
 * says so and shows no settings at all, because sample values would read as the real ones.
 */
export function SkybergaSettingsApp({ api }: { api?: SkybergaPreloadApi | null }) {
  // Read once: a window either was given the API when it loaded, or it was not.
  const [resolved] = useState(() => (api === undefined ? resolveSkybergaPreloadApi() : api))
  const live = api === undefined ? resolved : api

  if (!live) return <SkybergaUnavailable title="Skyberga settings are not available here" />

  return <Settings bridge={live.settings} saved={live.saved} notes={live.notes} />
}
