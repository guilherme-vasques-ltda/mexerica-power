import { useEffect, useState } from 'react'

import { SettingsCard } from '../voice/SettingsCard'

import { sky } from './copy.ts'
import { engineLine } from './engine-line.ts'

import type { EngineStatus } from '../../../../../packages/skyberga/src/engine-status.ts'
import type { SkybergaSettingsBridge } from './bridge.ts'

/** Settings › Skyberga: which engine acts here, or the concrete reason it cannot. */
export function EngineCard({ engine }: { engine: NonNullable<SkybergaSettingsBridge['engine']> }) {
  const [status, setStatus] = useState<EngineStatus | null | undefined>(undefined)

  useEffect(() => {
    let live = true

    engine().then(
      (value) => {
        if (live) setStatus(value)
      },
      () => {
        if (live) setStatus(null)
      },
    )

    return () => {
      live = false
    }
  }, [engine])

  const line = status === undefined ? null : engineLine(status)

  return (
    <SettingsCard title={sky('Skyberga engine')}>
      <p
        role={line?.problem ? 'alert' : 'status'}
        className={`px-4 py-3 text-[12.5px] ${line?.problem ? 'text-status-danger' : 'text-secondary'}`}
      >
        {line?.text ?? sky('Checking the engine…')}
      </p>
    </SettingsCard>
  )
}
