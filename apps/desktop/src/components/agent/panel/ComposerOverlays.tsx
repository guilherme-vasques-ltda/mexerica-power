// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useContext } from 'react'

import { BergaScreenContext } from '../../../mexerica/berga/screen/context'

import { currentModel } from './creditNotice'
import { AgentStatusBanner } from './ReadOnlyNotice'

import type { AgentDevice } from '../../../api/device-types'
import type { RuntimeControl } from './RuntimeSelector'
import type { SessionConfigState } from '../../../api/session-config-types'
import type { ReactNode } from 'react'

/** Stack the reply and status overlays above the composer instead of letting them overlap. */
export function ComposerOverlays({
  aboveStatus,
  inFlow,
  readOnly,
  runtimeControl,
  hero,
  switchAgent,
  modelControl,
  device,
  reloadDevice,
  diskCovered,
}: {
  aboveStatus?: ReactNode
  inFlow?: boolean
  readOnly: boolean
  runtimeControl?: RuntimeControl
  hero: boolean
  switchAgent?: () => void
  /** An open conversation's settings; a new chat's model comes with its `runtimeControl`. */
  modelControl?: { data?: SessionConfigState }
  device?: AgentDevice
  reloadDevice: () => void
  diskCovered: boolean
}) {
  const model = runtimeControl?.model ?? currentModel(modelControl?.data)
  const newScreen = useContext(BergaScreenContext)

  return (
    <div
      className={
        inFlow
          ? undefined
          : clsx(
              'absolute inset-x-0 bottom-full',
              // The waiting line stays, so it takes its own room instead of covering a message.
              newScreen && 'has-[[data-waiting-line]]:static',
            )
      }
    >
      {aboveStatus}
      {!readOnly && runtimeControl && (
        <AgentStatusBanner
          control={runtimeControl}
          model={model}
          hero={hero}
          onSwitchAgent={switchAgent}
          device={device}
          reloadDevice={reloadDevice}
          diskCovered={diskCovered}
        />
      )}
    </div>
  )
}
